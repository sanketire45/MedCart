// SQLite database (built into Node 22+, no install needed).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(ROOT, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'medcart.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'store_owner')),
  address     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A local medical shop / pharmacy
CREATE TABLE IF NOT EXISTS stores (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id     INTEGER REFERENCES users(id),
  name         TEXT NOT NULL,
  address      TEXT NOT NULL,
  area         TEXT,
  city         TEXT NOT NULL DEFAULT 'Pune',
  pincode      TEXT,
  phone        TEXT,
  license_no   TEXT,
  lat          REAL NOT NULL,
  lng          REAL NOT NULL,
  open_time    TEXT NOT NULL DEFAULT '08:00',
  close_time   TEXT NOT NULL DEFAULT '22:00',
  is_open      INTEGER NOT NULL DEFAULT 1,
  rating       REAL NOT NULL DEFAULT 4.2,
  rating_count INTEGER NOT NULL DEFAULT 0,
  prep_mins    INTEGER NOT NULL DEFAULT 10,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Master medicine catalog shared by all stores
CREATE TABLE IF NOT EXISTS medicines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  brand         TEXT,
  generic_name  TEXT NOT NULL,          -- salt / composition, used to find substitutes
  manufacturer  TEXT,
  category      TEXT,
  form          TEXT,                   -- tablet, capsule, syrup, gel ...
  pack_size     TEXT,
  pack_units    INTEGER,                -- tablets per strip, used for dosage -> qty
  mrp           REAL NOT NULL,
  rx_required   INTEGER NOT NULL DEFAULT 0,
  is_generic    INTEGER NOT NULL DEFAULT 0,
  description   TEXT
);

-- What each store stocks and at what price
CREATE TABLE IF NOT EXISTS inventory (
  store_id     INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  medicine_id  INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  price        REAL NOT NULL,
  stock        INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (store_id, medicine_id)
);
CREATE INDEX IF NOT EXISTS idx_inventory_medicine ON inventory(medicine_id);

CREATE TABLE IF NOT EXISTS prescriptions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id),
  file_path      TEXT NOT NULL,
  original_name  TEXT,
  extracted_text TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  store_id         INTEGER NOT NULL REFERENCES stores(id),
  prescription_id  INTEGER REFERENCES prescriptions(id),
  status           TEXT NOT NULL DEFAULT 'placed',
  subtotal         REAL NOT NULL,
  mrp_total        REAL NOT NULL,
  delivery_fee     REAL NOT NULL,
  total            REAL NOT NULL,
  payment_method   TEXT NOT NULL DEFAULT 'cod',
  delivery_address TEXT NOT NULL,
  delivery_phone   TEXT NOT NULL,
  delivery_lat     REAL,
  delivery_lng     REAL,
  distance_km      REAL,
  eta_mins         INTEGER,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_store ON orders(store_id);

CREATE TABLE IF NOT EXISTS order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  medicine_id  INTEGER NOT NULL REFERENCES medicines(id),
  name         TEXT NOT NULL,
  qty          INTEGER NOT NULL,
  price        REAL NOT NULL,
  mrp          REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS order_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Lightweight migrations: add columns introduced after the first release
function addColumn(table, column, definition) {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn('prescriptions', 'mime_type', 'TEXT');
addColumn('prescriptions', 'engine', 'TEXT'); // 'ai' (vision model) or 'ocr' (tesseract)
addColumn('prescriptions', 'items_json', 'TEXT'); // detected medicines, for refills
addColumn('prescriptions', 'doctor_name', 'TEXT');
addColumn('prescriptions', 'patient_name', 'TEXT');
addColumn('prescriptions', 'rx_date', 'TEXT');
addColumn('prescriptions', 'notes', 'TEXT');
addColumn('orders', 'rating', 'INTEGER');
addColumn('orders', 'review', 'TEXT');
addColumn('orders', 'status_note', 'TEXT'); // e.g. reason for rejection

// Store onboarding: link a store to its map listing (so it can't be claimed twice),
// a store-wide discount on MRP, and licence verification status.
addColumn('stores', 'source', "TEXT NOT NULL DEFAULT 'manual'"); // manual | google | osm
addColumn('stores', 'source_id', 'TEXT'); // Google place ID or OpenStreetMap element
addColumn('stores', 'discount_pct', 'REAL');
addColumn('stores', 'verified', 'INTEGER NOT NULL DEFAULT 1'); // new sign-ups start at 0
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_stores_source ON stores(source, source_id) WHERE source_id IS NOT NULL');

/** Run fn inside a transaction; rolls back if it throws. */
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true; // safe to show to the user, even for 5xx
  }
}
