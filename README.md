# MedCart

A medicine delivery marketplace, built like a food delivery app: local pharmacies list their stock and prices, and customers compare them and order for fast delivery. Showing every store's price side by side breaks the "pay MRP at the one shop nearby" monopoly.

## Run it locally

Requirements: **Node.js 22.5 or newer** (uses Node's built-in SQLite, so there is no database to install).

```bash
npm run setup
```

```bash
npm run dev
```

- Website: http://localhost:5173
- API: http://localhost:4000/api

On first start the database is created and filled with demo data: 10 pharmacies around Pune, about 60 medicines, and different prices and stock at each store.

| Demo login | Phone |
|---|---|
| Customer | `9999999999` |
| Pharmacy owner (owns all 10 demo stores) | `9876500000` |

No OTP is sent in demo mode. Any new 10-digit number plus a name creates an account.

To wipe everything back to the demo data, stop the server first, then run:

```bash
npm run reset-db
```

## What it does

**Customers**
- Pick a delivery area or use GPS. Pharmacies are sorted by distance and show ETA, rating and hours.
- Search by brand, salt or category. Typos are tolerated ("azithrall" finds Azithral).
- Medicine page: price at every nearby store, cheapest first, plus **cheaper substitutes with the same composition** (such as generics).
- **Prescription upload**: the photo is read by OCR, then medicine names, strengths and dosage are detected ("1-0-1 x 5 days" works out how many strips to buy). Every nearby pharmacy is then ranked for the *whole list*: how many items it has, total price, delivery time. You can optionally allow same-salt substitutes. Click "Try with a sample prescription" to see this without a real one.
- Cart from one pharmacy at a time, as on Swiggy/Zomato. Live bill from the server, with free delivery above ₹299.
- Rx-only medicines can't be ordered without an attached prescription.
- Live order tracking: placed → accepted → packed → out for delivery → delivered.

**Pharmacy partners** (`/partner`)
- Register a pharmacy (address, licence number, location, hours, open/closed switch).
- Manage inventory: add products from the shared catalog, set your price (capped at MRP) and stock, and create catalog items that are missing.
- Incoming orders refresh on their own. View the customer's prescription, then accept, reject, pack, dispatch and deliver. Stock is deducted on order and put back on reject or cancel.

## Architecture

```
client/  React 19 + Vite + React Router         (port 5173, proxies /api to the server)
server/  Node + Express 5 + SQLite (node:sqlite) (port 4000)
         tesseract.js for prescription OCR (runs locally)
```

```
server/src/
  index.js              app setup, error handling, serves client/dist in production
  db.js                 schema (users, stores, medicines, inventory, prescriptions, orders, order_items, order_events)
  seed.js               demo pharmacies, catalog, per-store prices
  lib/geo.js            distance (haversine), ETA, delivery fee, demo areas
  lib/pricing.js        nearby stores, cheapest offers, server-side cart pricing
  lib/matcher.js        OCR text -> catalog medicines (fuzzy match, strength, dosage -> qty)
  lib/ocr.js            Tesseract wrapper
  routes/catalog.js     /stores, /medicines/search, /medicines/:id (offers + substitutes)
  routes/prescriptions.js  upload + OCR, re-parse text, quote the whole list across stores
  routes/orders.js      preview bill, checkout, my orders, tracking, cancel
  routes/owner.js       partner: stores, inventory, catalog additions, order status
client/src/
  context/AppContext.jsx  auth, location, cart (one store at a time)
  pages/                  Home, Search, Medicine, Store, Prescription, Cart, Orders, OrderDetail, Login, Partner
```

**Data model in one line:** a shared `medicines` catalog (with `generic_name` = salt + strength, which is how substitutes are found), plus an `inventory(store_id, medicine_id, price, stock)` table, which is each shop's own price list. Every price comparison is a query over `inventory`.

**Prices are never trusted from the browser.** Checkout re-prices the cart, checks stock and delivery radius, and enforces the prescription rule on the server inside a transaction.

Prescription images are private. Only the person who uploaded one, or the pharmacy fulfilling an order that uses it, can view it.

## Main API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/login` | phone + name login (demo, no OTP) |
| GET | `/api/stores?lat&lng` | pharmacies by distance |
| GET | `/api/stores/:id` | store + its inventory |
| GET | `/api/medicines/search?q&category&lat&lng` | search with lowest nearby price |
| GET | `/api/medicines/:id?lat&lng` | price at each store + substitutes |
| POST | `/api/prescriptions` | upload image → OCR → detected medicines |
| POST | `/api/prescriptions/parse` | detect medicines from typed text |
| POST | `/api/prescriptions/quote` | rank stores for a list of medicines |
| POST | `/api/orders/preview` · `/api/orders` | bill preview · place order |
| GET | `/api/orders/:id` | tracking |
| * | `/api/owner/...` | partner dashboard APIs |

## Known limits of this MVP and next steps

1. **Handwritten prescriptions.** Tesseract reads printed text well but handwriting badly. Swap `server/src/lib/ocr.js` for a vision model (Google Vision, AWS Textract or an LLM with vision). The matcher, and the editable review screen in front of it, stay the same.
2. **Real auth.** Use SMS OTP (MSG91, Twilio) and JWT or secure cookies.
3. **Payments.** Add UPI/cards through Razorpay or Cashfree. Only COD and UPI-on-delivery exist today.
4. **Delivery partners.** Add a rider app or role with assignment and live location, or integrate Dunzo/Porter/Shadowfax.
5. **Database.** Move to PostgreSQL + PostGIS for real geo queries at scale. The schema ports over directly.
6. **Compliance (India).** Verify pharmacy drug licences, have a pharmacist verify every Rx order, keep prescription records, and follow the e-pharmacy rules and DPDP Act for health data.
7. **Catalog.** Import a full medicine master (around 100k SKUs) instead of the 60 demo items. Store owners could then sync stock from their billing software (Marg, GoFrugal) instead of typing it in.
8. **Push notifications** to stores for new orders (web push or WhatsApp), and ratings and reviews.
