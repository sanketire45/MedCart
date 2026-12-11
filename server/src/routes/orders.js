// Checkout and order tracking for customers.
import { Router } from 'express';
import { db, HttpError, tx } from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { priceOrder } from '../lib/pricing.js';

const router = Router();

export const STATUS_FLOW = ['placed', 'accepted', 'packed', 'out_for_delivery', 'delivered'];

// Bill preview for the cart page: live prices, stock checks, delivery fee
router.post('/orders/preview', (req, res) => {
  res.json(priceOrder(req.body));
});

router.post('/orders', requireAuth, (req, res) => {
  const { store_id, items, lat, lng, prescription_id } = req.body;
  const address = String(req.body.address || '').trim();
  const phone = String(req.body.phone || req.user.phone).replace(/\D/g, '').slice(-10);
  const payment = ['cod', 'upi_on_delivery'].includes(req.body.payment_method) ? req.body.payment_method : 'cod';
  if (address.length < 10) throw new HttpError(400, 'Please enter your full delivery address');
  if (!/^\d{10}$/.test(phone)) throw new HttpError(400, 'Please enter a valid phone number');

  const orderId = tx(() => {
    const bill = priceOrder({ store_id, items, lat, lng });
    let rxId = null;
    if (prescription_id) {
      const p = db.prepare('SELECT id FROM prescriptions WHERE id = ? AND user_id = ?').get(prescription_id, req.user.id);
      if (!p) throw new HttpError(400, 'Prescription not found');
      rxId = p.id;
    }
    if (bill.rx_required && !rxId) {
      const names = bill.lines.filter((l) => l.rx_required).map((l) => l.name).join(', ');
      throw new HttpError(400, `A doctor's prescription is required for: ${names}`);
    }

    const id = Number(
      db
        .prepare(
          `INSERT INTO orders (user_id, store_id, prescription_id, subtotal, mrp_total, delivery_fee, total, payment_method,
             delivery_address, delivery_phone, delivery_lat, delivery_lng, distance_km, eta_mins)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(req.user.id, bill.store.id, rxId, bill.subtotal, bill.mrp_total, bill.delivery_fee, bill.total, payment,
          address, phone, Number(lat) || null, Number(lng) || null, bill.distance_km, bill.eta_mins).lastInsertRowid
    );
    const insItem = db.prepare('INSERT INTO order_items (order_id, medicine_id, name, qty, price, mrp) VALUES (?, ?, ?, ?, ?, ?)');
    const decStock = db.prepare('UPDATE inventory SET stock = stock - ? WHERE store_id = ? AND medicine_id = ?');
    for (const l of bill.lines) {
      insItem.run(id, l.medicine_id, l.name, l.qty, l.price, l.mrp);
      decStock.run(l.qty, bill.store.id, l.medicine_id);
    }
    db.prepare("INSERT INTO order_events (order_id, status) VALUES (?, 'placed')").run(id);
    if (!req.user.address) db.prepare('UPDATE users SET address = ? WHERE id = ?').run(address, req.user.id);
    return id;
  });
  res.status(201).json({ id: orderId });
});

router.get('/orders', requireAuth, (req, res) => {
  const orders = db
    .prepare(
      `SELECT o.*, s.name AS store_name, s.area AS store_area,
         (SELECT GROUP_CONCAT(name || ' × ' || qty, ', ') FROM order_items WHERE order_id = o.id) AS items_summary
       FROM orders o JOIN stores s ON s.id = o.store_id
       WHERE o.user_id = ? ORDER BY o.id DESC`
    )
    .all(req.user.id);
  res.json({ orders });
});

/** Loads an order with items + timeline; visible to the customer and to the store's owner. */
export function loadOrder(id, user) {
  const order = db
    .prepare(
      `SELECT o.*, s.name AS store_name, s.area AS store_area, s.address AS store_address, s.phone AS store_phone,
         s.owner_id, u.name AS customer_name
       FROM orders o JOIN stores s ON s.id = o.store_id JOIN users u ON u.id = o.user_id WHERE o.id = ?`
    )
    .get(id);
  if (!order) throw new HttpError(404, 'Order not found');
  if (order.user_id !== user.id && order.owner_id !== user.id) throw new HttpError(403, 'Not allowed');
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(id);
  order.events = db.prepare('SELECT status, created_at FROM order_events WHERE order_id = ? ORDER BY id').all(id);
  return order;
}

export function restock(orderId) {
  const o = db.prepare('SELECT store_id FROM orders WHERE id = ?').get(orderId);
  const inc = db.prepare('UPDATE inventory SET stock = stock + ? WHERE store_id = ? AND medicine_id = ?');
  for (const it of db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId)) inc.run(it.qty, o.store_id, it.medicine_id);
}

router.get('/orders/:id', requireAuth, (req, res) => res.json({ order: loadOrder(req.params.id, req.user) }));

router.post('/orders/:id/cancel', requireAuth, (req, res) => {
  const order = loadOrder(req.params.id, req.user);
  if (order.user_id !== req.user.id) throw new HttpError(403, 'Not allowed');
  if (order.status !== 'placed') throw new HttpError(400, 'This order can no longer be cancelled');
  tx(() => {
    db.prepare("UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(order.id);
    db.prepare("INSERT INTO order_events (order_id, status) VALUES (?, 'cancelled')").run(order.id);
    restock(order.id);
  });
  res.json({ order: loadOrder(order.id, req.user) });
});

// Rate a delivered order; updates the pharmacy's average rating
router.post('/orders/:id/rate', requireAuth, (req, res) => {
  const order = loadOrder(req.params.id, req.user);
  if (order.user_id !== req.user.id) throw new HttpError(403, 'Not allowed');
  if (order.status !== 'delivered') throw new HttpError(400, 'You can rate an order after it is delivered');
  if (order.rating) throw new HttpError(400, 'You have already rated this order');
  const rating = parseInt(req.body.rating, 10);
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, 'Rating must be between 1 and 5');
  const review = String(req.body.review || '').trim().slice(0, 500) || null;
  tx(() => {
    db.prepare('UPDATE orders SET rating = ?, review = ? WHERE id = ?').run(rating, review, order.id);
    db.prepare(
      `UPDATE stores SET rating = ROUND((rating * rating_count + ?) / (rating_count + 1), 1), rating_count = rating_count + 1 WHERE id = ?`
    ).run(rating, order.store_id);
  });
  res.json({ order: loadOrder(order.id, req.user) });
});

// Current prices and availability for re-ordering a past order
router.get('/orders/:id/reorder', requireAuth, (req, res) => {
  const order = loadOrder(req.params.id, req.user);
  if (order.user_id !== req.user.id) throw new HttpError(403, 'Not allowed');
  const store = db.prepare('SELECT id, name, area, is_open FROM stores WHERE id = ?').get(order.store_id);
  const row = db.prepare(
    `SELECT m.*, i.price, i.stock FROM medicines m LEFT JOIN inventory i ON i.medicine_id = m.id AND i.store_id = ? WHERE m.id = ?`
  );
  const items = order.items.map((it) => {
    const r = row.get(order.store_id, it.medicine_id);
    return { ...r, qty: it.qty, available: r.price != null && r.stock >= it.qty };
  });
  res.json({ store, items, prescription_id: order.prescription_id });
});

export default router;
