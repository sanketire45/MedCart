// Pharmacy partner panel: manage stores, inventory/prices and incoming orders.
import { Router } from 'express';
import multer from 'multer';
import { db, HttpError, tx } from '../db.js';
import { rateLimit, requireAuth, requireOwner } from '../lib/auth.js';
import { invalidateMatcherIndex } from '../lib/matcher.js';
import { extractText } from '../lib/ocr.js';
import { discountedPrice } from '../lib/pricing.js';
import { matchRows, rowsFromAiInvoice, rowsFromCsv, rowsFromOcrText } from '../lib/stockImport.js';
import { describeAIError, readInvoiceWithAI, visionEnabled } from '../lib/vision.js';
import { loadOrder, restock } from './orders.js';

const router = Router();

router.post('/owner/become-partner', requireAuth, (req, res) => {
  db.prepare("UPDATE users SET role = 'store_owner' WHERE id = ?").run(req.user.id);
  res.json({ ok: true });
});

router.use('/owner', requireOwner);

function ownStore(req, id) {
  const store = db.prepare('SELECT * FROM stores WHERE id = ? AND owner_id = ?').get(id, req.user.id);
  if (!store) throw new HttpError(404, 'Store not found');
  return store;
}

export function storeFields(body) {
  const f = {
    name: String(body.name || '').trim(),
    address: String(body.address || '').trim(),
    area: String(body.area || '').trim(),
    city: String(body.city || 'Pune').trim(),
    pincode: String(body.pincode || '').trim(),
    phone: String(body.phone || '').trim(),
    license_no: String(body.license_no || '').trim(),
    lat: parseFloat(body.lat),
    lng: parseFloat(body.lng),
    open_time: /^\d{2}:\d{2}$/.test(body.open_time) ? body.open_time : '08:00',
    close_time: /^\d{2}:\d{2}$/.test(body.close_time) ? body.close_time : '22:00',
    prep_mins: Math.min(60, Math.max(3, parseInt(body.prep_mins, 10) || 10)),
    is_open: body.is_open === false || body.is_open === 0 ? 0 : 1,
  };
  if (!f.name || !f.address) throw new HttpError(400, 'Store name and address are required');
  if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng)) throw new HttpError(400, 'Store location (latitude/longitude) is required');
  return f;
}

router.get('/owner/stores', (req, res) => {
  const stores = db
    .prepare(
      `SELECT s.*,
         (SELECT COUNT(*) FROM inventory WHERE store_id = s.id) AS item_count,
         (SELECT COUNT(*) FROM inventory WHERE store_id = s.id AND stock <= 5) AS low_stock,
         (SELECT COUNT(*) FROM orders WHERE store_id = s.id AND status IN ('placed','accepted','packed','out_for_delivery')) AS active_orders
       FROM stores s WHERE owner_id = ? ORDER BY s.name`
    )
    .all(req.user.id);
  res.json({ stores });
});

router.post('/owner/stores', (req, res) => {
  const f = storeFields(req.body);
  const id = db
    .prepare(
      `INSERT INTO stores (owner_id, name, address, area, city, pincode, phone, license_no, lat, lng, open_time, close_time, prep_mins, is_open, rating, rating_count, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.0, 0, 0)`
    )
    .run(req.user.id, f.name, f.address, f.area, f.city, f.pincode, f.phone, f.license_no, f.lat, f.lng, f.open_time, f.close_time, f.prep_mins, f.is_open)
    .lastInsertRowid;
  res.status(201).json({ store: db.prepare('SELECT * FROM stores WHERE id = ?').get(id) });
});

router.put('/owner/stores/:id', (req, res) => {
  const store = ownStore(req, req.params.id);
  const f = storeFields({ ...store, ...req.body });
  db.prepare(
    `UPDATE stores SET name=?, address=?, area=?, city=?, pincode=?, phone=?, license_no=?, lat=?, lng=?, open_time=?, close_time=?, prep_mins=?, is_open=? WHERE id=?`
  ).run(f.name, f.address, f.area, f.city, f.pincode, f.phone, f.license_no, f.lat, f.lng, f.open_time, f.close_time, f.prep_mins, f.is_open, store.id);
  res.json({ store: db.prepare('SELECT * FROM stores WHERE id = ?').get(store.id) });
});

router.get('/owner/stores/:id/inventory', (req, res) => {
  const store = ownStore(req, req.params.id);
  const items = db
    .prepare(
      `SELECT m.*, i.price, i.stock, i.updated_at FROM inventory i JOIN medicines m ON m.id = i.medicine_id
       WHERE i.store_id = ? ORDER BY m.name`
    )
    .all(store.id);
  res.json({ items });
});

// Add or update one medicine's price & stock in this store
router.put('/owner/stores/:id/inventory', (req, res) => {
  const store = ownStore(req, req.params.id);
  const med = db.prepare('SELECT * FROM medicines WHERE id = ?').get(req.body.medicine_id);
  if (!med) throw new HttpError(404, 'Medicine not found');
  const price = Math.round(parseFloat(req.body.price) * 100) / 100;
  const stock = parseInt(req.body.stock, 10);
  if (!(price > 0)) throw new HttpError(400, 'Enter a valid price');
  if (price > med.mrp) throw new HttpError(400, `Price cannot be above MRP (₹${med.mrp})`);
  if (!(stock >= 0)) throw new HttpError(400, 'Enter a valid stock quantity');
  db.prepare(
    `INSERT INTO inventory (store_id, medicine_id, price, stock) VALUES (?, ?, ?, ?)
     ON CONFLICT (store_id, medicine_id) DO UPDATE SET price = excluded.price, stock = excluded.stock, updated_at = datetime('now')`
  ).run(store.id, med.id, price, stock);
  res.json({ ok: true });
});

router.delete('/owner/stores/:id/inventory/:medicineId', (req, res) => {
  const store = ownStore(req, req.params.id);
  db.prepare('DELETE FROM inventory WHERE store_id = ? AND medicine_id = ?').run(store.id, req.params.medicineId);
  res.json({ ok: true });
});

// Store-wide discount on MRP; optionally re-price everything already listed
router.post('/owner/stores/:id/discount', (req, res) => {
  const store = ownStore(req, req.params.id);
  const d = parseFloat(req.body.discount_pct);
  if (!(d >= 0 && d <= 50)) throw new HttpError(400, 'Discount must be between 0% and 50%');
  const rows = db.prepare('SELECT i.medicine_id, m.mrp FROM inventory i JOIN medicines m ON m.id = i.medicine_id WHERE i.store_id = ?').all(store.id);
  const reprice = req.body.apply_to_all !== false;
  tx(() => {
    db.prepare('UPDATE stores SET discount_pct = ? WHERE id = ?').run(d, store.id);
    if (!reprice) return;
    const upd = db.prepare("UPDATE inventory SET price = ?, updated_at = datetime('now') WHERE store_id = ? AND medicine_id = ?");
    for (const r of rows) upd.run(discountedPrice(r.mrp, d), store.id, r.medicine_id);
  });
  res.json({ discount_pct: d, updated: reprice ? rows.length : 0 });
});

// Stock import: a photo/PDF of a distributor bill, or a CSV exported from billing software
const IMPORT_TYPES = /^(image\/(jpeg|png|webp)|application\/pdf|text\/csv|text\/plain|application\/vnd\.ms-excel|application\/csv)$/;
const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    IMPORT_TYPES.test(file.mimetype) || /\.csv$/i.test(file.originalname)
      ? cb(null, true)
      : cb(new HttpError(400, 'Upload a photo of the bill (JPG, PNG), a PDF, or a CSV file')),
});
const importLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many imports. Please wait a few minutes.' });
const isCsv = (file) => /csv|ms-excel|text\/plain/.test(file.mimetype) || /\.csv$/i.test(file.originalname);

router.post('/owner/stores/:id/import', importLimit, importUpload.single('file'), async (req, res) => {
  const store = ownStore(req, req.params.id);
  const file = req.file;
  if (!file) throw new HttpError(400, 'No file uploaded');

  let engine = null;
  let note = null;
  let parsed;
  if (isCsv(file)) {
    engine = 'csv';
    parsed = matchRows(rowsFromCsv(file.buffer.toString('utf8')));
  } else {
    if (visionEnabled()) {
      try {
        const bill = await readInvoiceWithAI(file.buffer, file.mimetype);
        if (!bill.is_invoice) note = "This doesn't look like a bill or stock list. Check the photo.";
        engine = 'ai';
        parsed = matchRows(rowsFromAiInvoice(bill.items));
      } catch (err) {
        console.warn('AI bill reading failed, using OCR:', describeAIError(err));
        note = `AI reading failed (${describeAIError(err)}), so basic scanning was used.`;
      }
    }
    if (!engine) {
      if (file.mimetype === 'application/pdf') throw new HttpError(400, 'Reading PDF bills needs AI reading to be enabled. Upload a photo or a CSV instead.');
      engine = 'ocr';
      parsed = matchRows(rowsFromOcrText(await extractText(file.buffer)));
    }
  }

  const existing = db.prepare('SELECT price, stock FROM inventory WHERE store_id = ? AND medicine_id = ?');
  const items = parsed.items.map(({ medicine: m, qty, line, confidence }) => {
    const have = existing.get(store.id, m.id);
    return {
      medicine: { id: m.id, name: m.name, generic_name: m.generic_name, pack_size: m.pack_size, mrp: m.mrp, rx_required: m.rx_required, form: m.form },
      qty,
      price: have?.price ?? discountedPrice(m.mrp, store.discount_pct ?? 10),
      current_stock: have ? have.stock : null,
      line,
      confidence,
    };
  });
  res.json({ engine, note, items, unmatched: parsed.unmatched });
});

// Apply a reviewed import. mode "add" adds to current stock, "set" replaces it.
router.post('/owner/stores/:id/import/apply', (req, res) => {
  const store = ownStore(req, req.params.id);
  const mode = req.body.mode === 'set' ? 'set' : 'add';
  const list = Array.isArray(req.body.items) ? req.body.items.slice(0, 2000) : [];
  const getMed = db.prepare('SELECT id, mrp FROM medicines WHERE id = ?');
  const getInv = db.prepare('SELECT price, stock FROM inventory WHERE store_id = ? AND medicine_id = ?');
  const upsert = db.prepare(
    `INSERT INTO inventory (store_id, medicine_id, price, stock) VALUES (?, ?, ?, ?)
     ON CONFLICT (store_id, medicine_id) DO UPDATE SET price = excluded.price, stock = excluded.stock, updated_at = datetime('now')`
  );
  let added = 0;
  let updated = 0;
  tx(() => {
    for (const it of list) {
      const m = getMed.get(it.medicine_id);
      const qty = Math.min(9999, Math.max(0, parseInt(it.qty, 10) || 0));
      if (!m) continue;
      const have = getInv.get(store.id, m.id);
      let price = Math.round(parseFloat(it.price) * 100) / 100;
      if (!(price > 0 && price <= m.mrp)) price = have?.price ?? discountedPrice(m.mrp, store.discount_pct ?? 10);
      const stock = mode === 'add' && have ? Math.min(99999, have.stock + qty) : qty;
      upsert.run(store.id, m.id, price, stock);
      if (have) updated++;
      else added++;
    }
  });
  res.json({ added, updated });
});

/** Adds a product to the shared catalog and returns its id (caller refreshes the matcher index). */
export function insertMedicine(b) {
  const name = String(b.name || '').trim().slice(0, 120);
  const generic = String(b.generic_name || '').trim().slice(0, 200);
  const mrp = parseFloat(b.mrp);
  if (!name || !generic || !(mrp > 0 && mrp < 100000)) throw new HttpError(400, `${name || 'New product'}: name, composition and MRP are required`);
  return Number(db
    .prepare(
      `INSERT INTO medicines (name, brand, generic_name, manufacturer, category, form, pack_size, pack_units, mrp, rx_required, is_generic)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(name, b.brand?.trim() || null, generic, b.manufacturer?.trim() || null, b.category || null, b.form || 'tablet',
      b.pack_size?.trim() || null, parseInt(b.pack_units, 10) || null, mrp, b.rx_required ? 1 : 0, b.is_generic ? 1 : 0)
    .lastInsertRowid);
}

// Add a product that's missing from the shared catalog
router.post('/owner/medicines', (req, res) => {
  const id = insertMedicine(req.body);
  invalidateMatcherIndex();
  res.status(201).json({ medicine: db.prepare('SELECT * FROM medicines WHERE id = ?').get(id) });
});

router.get('/owner/orders', (req, res) => {
  const params = [req.user.id];
  let filter = '';
  if (req.query.store_id) {
    filter = 'AND o.store_id = ?';
    params.push(req.query.store_id);
  }
  const orders = db
    .prepare(
      `SELECT o.*, s.name AS store_name, u.name AS customer_name FROM orders o
       JOIN stores s ON s.id = o.store_id JOIN users u ON u.id = o.user_id
       WHERE s.owner_id = ? ${filter} ORDER BY o.id DESC LIMIT 200`
    )
    .all(...params);
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  res.json({ orders: orders.map((o) => ({ ...o, items: items.all(o.id) })) });
});

const TRANSITIONS = {
  placed: ['accepted', 'rejected'],
  accepted: ['packed', 'rejected'],
  packed: ['out_for_delivery'],
  out_for_delivery: ['delivered'],
};

router.patch('/owner/orders/:id', (req, res) => {
  const order = loadOrder(req.params.id, req.user);
  if (order.owner_id !== req.user.id) throw new HttpError(403, 'Not allowed');
  const next = req.body.status;
  if (!(TRANSITIONS[order.status] || []).includes(next)) throw new HttpError(400, `Cannot move order from ${order.status} to ${next}`);
  const note = String(req.body.note || '').trim().slice(0, 200) || null;
  if (next === 'rejected' && !note) throw new HttpError(400, 'Please give the customer a reason for rejecting');
  tx(() => {
    db.prepare("UPDATE orders SET status = ?, status_note = COALESCE(?, status_note), updated_at = datetime('now') WHERE id = ?").run(next, note, order.id);
    db.prepare('INSERT INTO order_events (order_id, status) VALUES (?, ?)').run(order.id, next);
    if (next === 'rejected') restock(order.id);
  });
  res.json({ order: loadOrder(order.id, req.user) });
});

export default router;
