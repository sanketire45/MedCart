// Pharmacy partner panel: manage stores, inventory/prices and incoming orders.
import { Router } from 'express';
import { db, HttpError, tx } from '../db.js';
import { requireAuth, requireOwner } from '../lib/auth.js';
import { invalidateMatcherIndex } from '../lib/matcher.js';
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
