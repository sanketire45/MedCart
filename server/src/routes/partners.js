// Pharmacy onboarding: find your store on the map, claim it, tick what you stock, go live.
import { Router } from 'express';
import { db, HttpError, tx } from '../db.js';
import { rateLimit, requireAuth } from '../lib/auth.js';
import { findPharmacies, placesSource } from '../lib/places.js';
import { discountedPrice } from '../lib/pricing.js';
import { invalidateMatcherIndex } from '../lib/matcher.js';
import { insertMedicine, storeFields } from './owner.js';

const router = Router();

// Map lookups hit free public services (or a paid Google key): keep them modest per user
const placesLimit = rateLimit({ windowMs: 60 * 1000, max: 12, message: 'Too many map searches. Please wait a minute.' });

router.get('/partners/places', requireAuth, placesLimit, async (req, res) => {
  const area = String(req.query.area || '').trim().slice(0, 100);
  const q = String(req.query.q || '').trim().slice(0, 60);
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);
  if (!area && !(Number.isFinite(lat) && Number.isFinite(lng))) throw new HttpError(400, 'Enter your area or use your current location');

  const result = await findPharmacies({ area, lat, lng, q });
  const registered = db.prepare('SELECT id FROM stores WHERE source = ? AND source_id = ?');
  result.places = result.places.map((p) => ({ ...p, store_id: registered.get(p.source, p.source_id)?.id ?? null }));
  res.json(result);
});

router.get('/partners/source', (_req, res) => res.json({ source: placesSource() }));

// The catalog, with the medicines most pharmacies carry pre-selected, so a new store
// can list its range in a couple of minutes instead of typing every product.
router.get('/partners/starter-kit', requireAuth, (_req, res) => {
  const meds = db
    .prepare(
      `SELECT m.id, m.name, m.generic_name, m.category, m.form, m.pack_size, m.mrp, m.rx_required, m.is_generic,
         (SELECT COUNT(*) FROM inventory i WHERE i.medicine_id = m.id) AS store_count
       FROM medicines m ORDER BY m.category, store_count DESC, m.name`
    )
    .all();
  const ranked = [...meds].sort((a, b) => b.store_count - a.store_count);
  const top = new Set(ranked.slice(0, Math.max(20, Math.round(meds.length * 0.6))).map((m) => m.id));
  res.json({ medicines: meds.map((m) => ({ ...m, suggested: top.has(m.id) })) });
});

/**
 * Register a pharmacy in one go: store details + listing link + discount + starting stock.
 * body: { ...store fields, source, source_id, discount_pct, default_stock, medicine_ids: [], new_medicines: [] }
 * new_medicines are products the owner created during sign-up; they join the shared catalog.
 */
router.post('/partners/register', requireAuth, (req, res) => {
  const b = req.body;
  const f = storeFields(b);
  if (f.license_no.length < 5) throw new HttpError(400, 'Enter your drug licence number (as printed on your Form 20/21 licence)');
  const source = ['google', 'osm'].includes(b.source) && b.source_id ? b.source : 'manual';
  const sourceId = source === 'manual' ? null : String(b.source_id).slice(0, 200);
  const discount = Math.min(50, Math.max(0, parseFloat(b.discount_pct) || 0));
  const stock = Math.min(999, Math.max(0, parseInt(b.default_stock, 10) || 20));
  const ids = [...new Set((Array.isArray(b.medicine_ids) ? b.medicine_ids : []).map(Number).filter(Number.isInteger))];
  const newMeds = (Array.isArray(b.new_medicines) ? b.new_medicines : []).slice(0, 50);

  if (sourceId && db.prepare('SELECT 1 FROM stores WHERE source = ? AND source_id = ?').get(source, sourceId)) {
    throw new HttpError(409, 'This pharmacy is already registered on MedCart. If it is yours, contact support to transfer it.');
  }

  const storeId = tx(() => {
    db.prepare("UPDATE users SET role = 'store_owner' WHERE id = ?").run(req.user.id);
    const id = Number(
      db
        .prepare(
          `INSERT INTO stores (owner_id, name, address, area, city, pincode, phone, license_no, lat, lng, open_time, close_time, prep_mins, is_open,
             rating, rating_count, source, source_id, discount_pct, verified)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.0, 0, ?, ?, ?, 0)`
        )
        .run(req.user.id, f.name, f.address, f.area, f.city, f.pincode, f.phone, f.license_no, f.lat, f.lng, f.open_time, f.close_time,
          f.prep_mins, f.is_open, source, sourceId, discount).lastInsertRowid
    );
    for (const nm of newMeds) ids.push(insertMedicine(nm));
    const getMed = db.prepare('SELECT id, mrp FROM medicines WHERE id = ?');
    const add = db.prepare('INSERT OR IGNORE INTO inventory (store_id, medicine_id, price, stock) VALUES (?, ?, ?, ?)');
    for (const mid of ids) {
      const m = getMed.get(mid);
      if (m) add.run(id, m.id, discountedPrice(m.mrp, discount), stock);
    }
    return id;
  });
  if (newMeds.length) invalidateMatcherIndex();

  const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
  const items = db.prepare('SELECT COUNT(*) AS n FROM inventory WHERE store_id = ?').get(storeId).n;
  res.status(201).json({ store, items });
});

export default router;
