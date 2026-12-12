// Public browsing: stores near you, medicine search, price comparison, substitutes.
import { Router } from 'express';
import { db } from '../db.js';
import { AREAS, DEFAULT_LOCATION, FREE_DELIVERY_ABOVE, MAX_RADIUS_KM, parseLocation, withDistance } from '../lib/geo.js';
import { fuzzySearch } from '../lib/matcher.js';
import { offerSummaries, storesNear } from '../lib/pricing.js';
import { CATEGORIES } from '../seed.js';
import { visionEnabled } from '../lib/vision.js';

// Escape LIKE wildcards so a search for "50%" or "a_b" is taken literally
const likeParam = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const LIKE_FIELDS = "(name LIKE ? ESCAPE '\\' OR brand LIKE ? ESCAPE '\\' OR generic_name LIKE ? ESCAPE '\\' OR manufacturer LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')";

const router = Router();

router.get('/meta', (_req, res) => {
  res.json({
    areas: AREAS,
    categories: CATEGORIES,
    defaultLocation: DEFAULT_LOCATION,
    maxRadiusKm: MAX_RADIUS_KM,
    freeDeliveryAbove: FREE_DELIVERY_ABOVE,
    aiReading: visionEnabled(),
  });
});

// Fast name suggestions for the search box
router.get('/medicines/suggest', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ suggestions: [] });
  let rows = db
    .prepare(
      `SELECT id, name, generic_name, rx_required FROM medicines WHERE ${LIKE_FIELDS}
       ORDER BY (name LIKE ? ESCAPE '\\') DESC, name LIMIT 7`
    )
    .all(...Array(5).fill(likeParam(q)), `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  if (!rows.length) rows = fuzzySearch(q, 5).map(({ id, name, generic_name, rx_required }) => ({ id, name, generic_name, rx_required }));
  res.json({ suggestions: rows });
});

router.get('/stores', (req, res) => {
  const loc = parseLocation(req.query);
  const q = String(req.query.q || '').trim().toLowerCase();
  const counts = new Map(
    db.prepare('SELECT store_id, COUNT(*) AS n FROM inventory WHERE stock > 0 GROUP BY store_id').all().map((r) => [r.store_id, r.n])
  );
  const stores = db
    .prepare('SELECT * FROM stores')
    .all()
    .filter((s) => !q || `${s.name} ${s.area} ${s.address}`.toLowerCase().includes(q))
    .map((s) => ({ ...withDistance(s, loc), item_count: counts.get(s.id) || 0 }))
    .sort((a, b) => b.is_open - a.is_open || a.distance_km - b.distance_km);
  res.json({ stores });
});

router.get('/stores/:id', (req, res) => {
  const loc = parseLocation(req.query);
  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.params.id);
  if (!store) return res.status(404).json({ error: 'Pharmacy not found' });
  const items = db
    .prepare(
      `SELECT m.*, i.price, i.stock FROM inventory i JOIN medicines m ON m.id = i.medicine_id
       WHERE i.store_id = ? ORDER BY m.category, m.name`
    )
    .all(store.id);
  res.json({ store: withDistance(store, loc), items });
});

router.get('/medicines/search', (req, res) => {
  const loc = parseLocation(req.query);
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || '').trim();
  const where = [];
  const params = [];
  if (q) {
    where.push(LIKE_FIELDS);
    params.push(...Array(5).fill(likeParam(q)));
  }
  if (category) {
    where.push('category = ?');
    params.push(category);
  }
  let medicines = db
    .prepare(`SELECT * FROM medicines ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY name LIMIT 100`)
    .all(...params);

  let fuzzy = false;
  if (q && !medicines.length) {
    medicines = fuzzySearch(q).filter((m) => !category || m.category === category);
    fuzzy = medicines.length > 0;
  }

  const ql = q.toLowerCase();
  const sort = String(req.query.sort || 'relevance');
  const saving = (m) => (m.min_price != null ? (m.mrp - m.min_price) / m.mrp : -1);
  let results = offerSummaries(medicines, loc);
  if (req.query.available === '1') results = results.filter((m) => m.store_count > 0);
  if (req.query.otc === '1') results = results.filter((m) => !m.rx_required);
  results.sort(
    (a, b) =>
      Number(b.store_count > 0) - Number(a.store_count > 0) ||
      (sort === 'price' ? (a.min_price ?? Infinity) - (b.min_price ?? Infinity) : 0) ||
      (sort === 'savings' ? saving(b) - saving(a) : 0) ||
      Number(b.name.toLowerCase().startsWith(ql)) - Number(a.name.toLowerCase().startsWith(ql)) ||
      a.name.localeCompare(b.name)
  );
  res.json({ results, fuzzy });
});

router.get('/medicines/:id', (req, res) => {
  const loc = parseLocation(req.query);
  const med = db.prepare('SELECT * FROM medicines WHERE id = ?').get(req.params.id);
  if (!med) return res.status(404).json({ error: 'Medicine not found' });

  const nearbyIds = new Set(storesNear(loc).map((s) => s.id));
  const offers = db
    .prepare('SELECT i.price, i.stock, s.* FROM inventory i JOIN stores s ON s.id = i.store_id WHERE i.medicine_id = ? AND s.is_open = 1')
    .all(med.id)
    .filter((r) => nearbyIds.has(r.id))
    .map((r) => {
      const s = withDistance(r, loc);
      return {
        store: { id: s.id, name: s.name, area: s.area, rating: s.rating, rating_count: s.rating_count, distance_km: s.distance_km, eta_mins: s.eta_mins, lat: s.lat, lng: s.lng },
        price: r.price,
        stock: r.stock,
      };
    })
    .sort((a, b) => (b.stock > 0) - (a.stock > 0) || a.price - b.price || a.store.distance_km - b.store.distance_km);

  // Same composition (salt + strength) from other manufacturers, cheapest first
  const substitutes = offerSummaries(
    db.prepare('SELECT * FROM medicines WHERE generic_name = ? AND id != ?').all(med.generic_name, med.id),
    loc
  ).sort((a, b) => (a.min_price ?? Infinity) - (b.min_price ?? Infinity));

  res.json({ medicine: med, offers, substitutes });
});

export default router;
