// Shared store/price lookups used by search, prescription quotes and checkout.
import { db, HttpError } from '../db.js';
import { deliveryFee, haversineKm, etaMins, MAX_RADIUS_KM, round2, withDistance } from './geo.js';

/** All open stores with distance from loc, nearest first. */
export function storesNear(loc, { onlyDeliverable = true } = {}) {
  return db
    .prepare('SELECT * FROM stores WHERE is_open = 1')
    .all()
    .map((s) => withDistance(s, loc))
    .filter((s) => !onlyDeliverable || s.deliverable)
    .sort((a, b) => a.distance_km - b.distance_km);
}

/** Map "storeId:medicineId" -> inventory row, for the given stores and medicines. */
export function inventoryMap(storeIds, medicineIds) {
  if (!storeIds.length || !medicineIds.length) return new Map();
  const rows = db
    .prepare(
      `SELECT * FROM inventory
       WHERE store_id IN (${storeIds.map(() => '?').join(',')})
         AND medicine_id IN (${medicineIds.map(() => '?').join(',')})`
    )
    .all(...storeIds, ...medicineIds);
  return new Map(rows.map((r) => [`${r.store_id}:${r.medicine_id}`, r]));
}

/** Cheapest in-stock offer summary for each medicine across nearby stores. */
export function offerSummaries(medicines, loc) {
  const stores = storesNear(loc);
  const inv = inventoryMap(stores.map((s) => s.id), medicines.map((m) => m.id));
  return medicines.map((m) => {
    const offers = stores
      .map((s) => ({ store: s, row: inv.get(`${s.id}:${m.id}`) }))
      .filter((o) => o.row && o.row.stock > 0)
      .sort((a, b) => a.row.price - b.row.price || a.store.distance_km - b.store.distance_km);
    const best = offers[0];
    return {
      ...m,
      store_count: offers.length,
      min_price: best ? best.row.price : null,
      max_price: offers.length ? offers[offers.length - 1].row.price : null,
      best_store: best
        ? { id: best.store.id, name: best.store.name, area: best.store.area, distance_km: best.store.distance_km, eta_mins: best.store.eta_mins, lat: best.store.lat, lng: best.store.lng }
        : null,
    };
  });
}

/**
 * Prices a cart against the database (never trust client prices).
 * items: [{ medicine_id, qty }]. Throws HttpError with a friendly message on problems.
 */
export function priceOrder({ store_id, items, lat, lng }) {
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(store_id);
  if (!store) throw new HttpError(404, 'Pharmacy not found');
  if (!store.is_open) throw new HttpError(400, `${store.name} is not accepting orders right now`);
  if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Your cart is empty');

  const getLine = db.prepare(
    `SELECT m.id, m.name, m.mrp, m.rx_required, m.pack_size, i.price, i.stock
     FROM medicines m LEFT JOIN inventory i ON i.medicine_id = m.id AND i.store_id = ?
     WHERE m.id = ?`
  );
  const lines = items.map(({ medicine_id, qty }) => {
    const q = Math.floor(Number(qty));
    if (!Number.isFinite(q) || q < 1 || q > 50) throw new HttpError(400, 'Invalid quantity');
    const row = getLine.get(store.id, medicine_id);
    if (!row) throw new HttpError(400, 'Unknown medicine in cart');
    if (row.price == null) throw new HttpError(400, `${row.name} is not sold by ${store.name}`);
    if (row.stock < q) {
      throw new HttpError(400, row.stock === 0 ? `${row.name} is out of stock` : `Only ${row.stock} of ${row.name} left`);
    }
    return { medicine_id: row.id, name: row.name, pack_size: row.pack_size, qty: q, price: row.price, mrp: row.mrp, rx_required: !!row.rx_required };
  });

  const hasLoc = Number.isFinite(parseFloat(lat)) && Number.isFinite(parseFloat(lng));
  const km = hasLoc ? haversineKm(parseFloat(lat), parseFloat(lng), store.lat, store.lng) : 3;
  if (km > MAX_RADIUS_KM) throw new HttpError(400, `${store.name} doesn't deliver to your location (${km.toFixed(1)} km away)`);

  const subtotal = round2(lines.reduce((s, l) => s + l.price * l.qty, 0));
  const mrp_total = round2(lines.reduce((s, l) => s + l.mrp * l.qty, 0));
  const delivery_fee = deliveryFee(subtotal, km);
  return {
    store: { id: store.id, name: store.name, area: store.area, address: store.address, phone: store.phone },
    lines,
    subtotal,
    mrp_total,
    savings: round2(mrp_total - subtotal),
    delivery_fee,
    total: round2(subtotal + delivery_fee),
    distance_km: Math.round(km * 10) / 10,
    eta_mins: etaMins(store, km),
    rx_required: lines.some((l) => l.rx_required),
  };
}

/** Selling price for a store-wide discount on MRP, rounded to 50 paise and never above MRP. */
export function discountedPrice(mrp, discountPct) {
  const d = Math.min(50, Math.max(0, Number(discountPct) || 0));
  return Math.min(mrp, Math.max(0.5, Math.round(mrp * (1 - d / 100) * 2) / 2));
}
