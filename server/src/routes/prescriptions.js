// Upload a prescription -> read it (vision AI, or local OCR) -> match medicines -> compare nearby stores.
import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, HttpError, UPLOAD_DIR } from '../db.js';
import { rateLimit, requireAuth } from '../lib/auth.js';
import { deliveryFee, parseLocation, round2 } from '../lib/geo.js';
import { mapAiMedicines, parsePrescription } from '../lib/matcher.js';
import { extractText } from '../lib/ocr.js';
import { inventoryMap, storesNear } from '../lib/pricing.js';
import { describeAIError, readPrescriptionWithAI, visionEnabled } from '../lib/vision.js';

const router = Router();

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' };

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT[file.mimetype] || '.bin'}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' && !visionEnabled()) {
      return cb(new HttpError(400, 'PDF prescriptions need AI reading to be enabled. Please upload a photo instead.'));
    }
    if (EXT[file.mimetype]) cb(null, true);
    else cb(new HttpError(400, 'Please upload a photo (JPG, PNG, WEBP) or a PDF of the prescription'));
  },
});

// AI reading costs money per call: cap it per user
const uploadLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 15, message: 'Too many uploads. Please wait a few minutes and try again.' });

/** Adds cheaper same-composition substitutes to each matched item. */
function withSubstitutes(parsed) {
  const subs = db.prepare('SELECT * FROM medicines WHERE generic_name = ? AND id != ? AND mrp < ? ORDER BY mrp LIMIT 2');
  return {
    ...parsed,
    items: parsed.items.map((it) => ({ ...it, substitutes: subs.all(it.medicine.generic_name, it.medicine.id, it.medicine.mrp) })),
  };
}

const storedItems = (items) =>
  JSON.stringify(items.map((i) => ({ medicine_id: i.medicine.id, qty: i.qty, line: i.line ?? null, confidence: i.confidence ?? null, dosage: i.dosage ?? null })));

/** Turns stored items back into full objects with current catalog data. */
function hydrate(json) {
  const getMed = db.prepare('SELECT * FROM medicines WHERE id = ?');
  const items = JSON.parse(json || '[]')
    .map((i) => ({ ...i, medicine: getMed.get(i.medicine_id) }))
    .filter((i) => i.medicine);
  return withSubstitutes({ items }).items;
}

router.post('/prescriptions', requireAuth, uploadLimit, upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  const mime = req.file.mimetype;
  let engine = 'ocr';
  let parsed = null;
  let meta = { doctor_name: null, patient_name: null, date: null, notes: null };
  let readError = null;
  let notPrescription = false;

  if (visionEnabled()) {
    try {
      const ai = await readPrescriptionWithAI(req.file.path, mime);
      engine = 'ai';
      notPrescription = !ai.is_prescription;
      meta = { doctor_name: ai.doctor_name, patient_name: ai.patient_name, date: ai.date, notes: ai.notes };
      parsed = mapAiMedicines(ai.medicines);
    } catch (err) {
      console.error('AI prescription reading failed, falling back to OCR:', describeAIError(err));
    }
  }
  if (!parsed) {
    if (mime === 'application/pdf') {
      readError = 'We could not read this PDF. Please upload a photo, or add the medicines below.';
      parsed = { items: [], unmatched: [], text: '' };
    } else {
      try {
        const text = await extractText(req.file.path);
        parsed = { ...parsePrescription(text), text };
      } catch (err) {
        console.error('OCR failed:', err.message);
        readError = 'We could not read this image automatically. Add the medicines below instead.';
        parsed = { items: [], unmatched: [], text: '' };
      }
    }
  }

  const id = db
    .prepare(
      `INSERT INTO prescriptions (user_id, file_path, original_name, mime_type, extracted_text, engine, items_json, doctor_name, patient_name, rx_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, req.file.filename, req.file.originalname, mime, parsed.text, engine, storedItems(parsed.items),
      meta.doctor_name, meta.patient_name, meta.date, meta.notes).lastInsertRowid;

  res.json({
    id: Number(id),
    engine,
    readError,
    notPrescription,
    ...meta,
    ...withSubstitutes(parsed),
  });
});

// Re-parse edited / typed text (no upload needed)
router.post('/prescriptions/parse', (req, res) => {
  res.json(withSubstitutes(parsePrescription(String(req.body.text || '').slice(0, 5000))));
});

router.get('/prescriptions', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.id, p.original_name, p.mime_type, p.engine, p.doctor_name, p.patient_name, p.rx_date, p.created_at, p.items_json,
         (SELECT COUNT(*) FROM orders o WHERE o.prescription_id = p.id) AS order_count
       FROM prescriptions p WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 50`
    )
    .all(req.user.id);
  const getName = db.prepare('SELECT name FROM medicines WHERE id = ?');
  res.json({
    prescriptions: rows.map(({ items_json, ...p }) => ({
      ...p,
      medicines: JSON.parse(items_json || '[]').map((i) => getName.get(i.medicine_id)?.name).filter(Boolean),
    })),
  });
});

function ownPrescription(req) {
  const p = db.prepare('SELECT * FROM prescriptions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!p) throw new HttpError(404, 'Prescription not found');
  return p;
}

// Saved prescription with its medicines, for refills
router.get('/prescriptions/:id', requireAuth, (req, res) => {
  const p = ownPrescription(req);
  res.json({
    id: p.id, engine: p.engine, mime_type: p.mime_type, doctor_name: p.doctor_name, patient_name: p.patient_name,
    date: p.rx_date, notes: p.notes, text: p.extracted_text, created_at: p.created_at,
    items: hydrate(p.items_json), unmatched: [],
  });
});

// Save the reviewed medicine list so the prescription can be reordered later
router.put('/prescriptions/:id/items', requireAuth, (req, res) => {
  const p = ownPrescription(req);
  const getMed = db.prepare('SELECT * FROM medicines WHERE id = ?');
  const items = (Array.isArray(req.body.items) ? req.body.items : [])
    .map((i) => ({ ...i, medicine: getMed.get(i.medicine_id), qty: Math.max(1, Math.min(20, parseInt(i.qty, 10) || 1)) }))
    .filter((i) => i.medicine);
  db.prepare('UPDATE prescriptions SET items_json = ? WHERE id = ?').run(storedItems(items), p.id);
  res.json({ ok: true });
});

router.delete('/prescriptions/:id', requireAuth, (req, res) => {
  const p = ownPrescription(req);
  const used = db.prepare('SELECT 1 FROM orders WHERE prescription_id = ?').get(p.id);
  if (used) throw new HttpError(400, 'This prescription is attached to an order and must be kept for pharmacy records');
  db.prepare('DELETE FROM prescriptions WHERE id = ?').run(p.id);
  fs.rmSync(path.join(UPLOAD_DIR, path.basename(p.file_path)), { force: true });
  res.json({ ok: true });
});

// Prescription files are health data: only the uploader, or the pharmacy fulfilling an order with it, may view.
router.get('/prescriptions/:id/file', requireAuth, (req, res) => {
  const p = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(req.params.id);
  if (!p) throw new HttpError(404, 'Not found');
  const allowed =
    p.user_id === req.user.id ||
    db
      .prepare('SELECT 1 FROM orders o JOIN stores s ON s.id = o.store_id WHERE o.prescription_id = ? AND s.owner_id = ?')
      .get(p.id, req.user.id);
  if (!allowed) throw new HttpError(403, 'Not allowed');
  res.set('Cache-Control', 'private, no-store');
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
          form: pick.m.form,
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
        store: { id: store.id, name: store.name, area: store.area, address: store.address, rating: store.rating, rating_count: store.rating_count, distance_km: store.distance_km, eta_mins: store.eta_mins, lat: store.lat, lng: store.lng },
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
