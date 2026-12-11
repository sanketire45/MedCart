// Upload a prescription -> OCR -> match medicines -> compare nearby stores for the whole list.
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, HttpError, UPLOAD_DIR } from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { deliveryFee, parseLocation, round2 } from '../lib/geo.js';
import { parsePrescription } from '../lib/matcher.js';
import { extractText } from '../lib/ocr.js';
import { inventoryMap, storesNear } from '../lib/pricing.js';

const router = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).toLowerCase() || '.png'}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|png|webp|bmp)$/.test(file.mimetype)) cb(null, true);
    else cb(new HttpError(400, 'Please upload a photo of the prescription (JPG, PNG or WEBP)'));
  },
});

/** Adds cheaper same-composition substitutes to each matched item. */
function withSubstitutes(parsed) {
  const subs = db.prepare('SELECT * FROM medicines WHERE generic_name = ? AND id != ? AND mrp < ? ORDER BY mrp LIMIT 2');
  return {
    ...parsed,
    items: parsed.items.map((it) => ({ ...it, substitutes: subs.all(it.medicine.generic_name, it.medicine.id, it.medicine.mrp) })),
  };
}

router.post('/prescriptions', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  let text = '';
  let ocrError = null;
  try {
    text = await extractText(req.file.path);
  } catch (err) {
    console.error('OCR failed:', err.message);
    ocrError = 'We could not read this image automatically. Type the medicine names below instead.';
  }
  const id = db
    .prepare('INSERT INTO prescriptions (user_id, file_path, original_name, extracted_text) VALUES (?, ?, ?, ?)')
    .run(req.user.id, req.file.filename, req.file.originalname, text).lastInsertRowid;
  res.json({ id: Number(id), text, ocrError, ...withSubstitutes(parsePrescription(text)) });
});

// Re-parse edited / typed text (no upload needed)
router.post('/prescriptions/parse', (req, res) => {
  res.json(withSubstitutes(parsePrescription(String(req.body.text || '').slice(0, 5000))));
});

router.get('/prescriptions', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id, original_name, created_at FROM prescriptions WHERE user_id = ? ORDER BY id DESC LIMIT 20')
    .all(req.user.id);
  res.json({ prescriptions: rows });
});

// Prescription images are health data: only the uploader, or the pharmacy fulfilling an order with it, may view.
router.get('/prescriptions/:id/file', requireAuth, (req, res) => {
  const p = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(req.params.id);
  if (!p) throw new HttpError(404, 'Not found');
  const allowed =
    p.user_id === req.user.id ||
    db
      .prepare('SELECT 1 FROM orders o JOIN stores s ON s.id = o.store_id WHERE o.prescription_id = ? AND s.owner_id = ?')
      .get(p.id, req.user.id);
  if (!allowed) throw new HttpError(403, 'Not allowed');
  res.sendFile(path.join(UPLOAD_DIR, path.basename(p.file_path)));
});

/**
 * Compare nearby stores for a whole list of medicines.
 * body: { items: [{ medicine_id, qty }], lat, lng, allow_substitutes }
 */
router.post('/prescriptions/quote', (req, res) => {
  const loc = parseLocation(req.body);
  const allowSubs = !!req.body.allow_substitutes;
  const reqItems = (Array.isArray(req.body.items) ? req.body.items : [])
    .map((it) => ({ med: db.prepare('SELECT * FROM medicines WHERE id = ?').get(it.medicine_id), qty: Math.max(1, Math.floor(Number(it.qty) || 1)) }))
    .filter((it) => it.med);
  if (!reqItems.length) throw new HttpError(400, 'Add at least one medicine');

  // candidate products per requested item: exact product, plus same-composition ones if allowed
  const sameSalt = db.prepare('SELECT * FROM medicines WHERE generic_name = ?');
  const candidates = reqItems.map((it) => (allowSubs ? sameSalt.all(it.med.generic_name) : [it.med]));
  const allMedIds = [...new Set(candidates.flat().map((m) => m.id))];

  const stores = storesNear(loc);
  const inv = inventoryMap(stores.map((s) => s.id), allMedIds);

  const quotes = stores
    .map((store) => {
      const lines = [];
      const missing = [];
      reqItems.forEach((it, idx) => {
        const options = candidates[idx]
          .map((m) => ({ m, row: inv.get(`${store.id}:${m.id}`) }))
          .filter((o) => o.row && o.row.stock >= it.qty)
          .sort((a, b) => (allowSubs ? a.row.price - b.row.price : 0));
        const exact = options.find((o) => o.m.id === it.med.id);
        const pick = allowSubs ? options[0] : exact;
        if (!pick) return missing.push({ medicine_id: it.med.id, name: it.med.name });
        lines.push({
          requested_id: it.med.id,
          medicine_id: pick.m.id,
          name: pick.m.name,
          pack_size: pick.m.pack_size,
          rx_required: !!pick.m.rx_required,
          mrp: pick.m.mrp,
          prescribed_mrp: it.med.mrp,
          price: pick.row.price,
          qty: it.qty,
          substituted: pick.m.id !== it.med.id,
        });
      });
      const subtotal = round2(lines.reduce((s, l) => s + l.price * l.qty, 0));
      // savings are measured against the prescribed products at MRP
      const mrp_total = round2(lines.reduce((s, l) => s + l.prescribed_mrp * l.qty, 0));
      const fee = deliveryFee(subtotal, store.distance_km);
      return {
        store: { id: store.id, name: store.name, area: store.area, address: store.address, rating: store.rating, distance_km: store.distance_km, eta_mins: store.eta_mins, lat: store.lat, lng: store.lng },
        lines,
        missing,
        available_count: lines.length,
        requested_count: reqItems.length,
        subtotal,
        mrp_total,
        savings: round2(mrp_total - subtotal),
        delivery_fee: fee,
        total: round2(subtotal + fee),
      };
    })
    .filter((q) => q.available_count > 0)
    .sort((a, b) => b.available_count - a.available_count || a.total - b.total || a.store.distance_km - b.store.distance_km);

  const complete = quotes.filter((q) => q.available_count === q.requested_count);
  const cheapest = complete.length ? complete.reduce((a, b) => (b.total < a.total ? b : a)) : null;
  const fastest = complete.length ? complete.reduce((a, b) => (b.store.eta_mins < a.store.eta_mins ? b : a)) : null;
  res.json({
    quotes: quotes.map((q) => ({
      ...q,
      badges: [q === cheapest && 'Cheapest', q === fastest && 'Fastest', q.available_count === q.requested_count && 'All items available'].filter(Boolean),
    })),
  });
});

export default router;
