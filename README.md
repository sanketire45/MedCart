# MedCart

A medicine delivery marketplace, built like a food delivery app: local pharmacies list their stock and prices, and customers compare them and order for fast delivery. Showing every store's price side by side breaks the "pay MRP at the one shop nearby" monopoly.

## Run it locally

Requirements: **Node.js 22.13 or newer** (uses Node's built-in SQLite, so there is no database to install).

```bash
npm run setup
```

```bash
npm run dev
```

- Website: http://localhost:5173
- API: http://localhost:4000/api

### Turn on AI reading for handwritten prescriptions (optional)

Without a key, the app reads **printed** prescriptions with local OCR (Tesseract). To read **handwritten** prescriptions and PDFs, add an Anthropic API key:

```bash
cp server/.env.example server/.env
```

Then put your key in `server/.env` (`ANTHROPIC_API_KEY=...`) and restart `npm run dev`. The upload page shows "AI prescription reading is on" when it is active.

- The model is `claude-opus-5-5` by default (`VISION_MODEL` and `VISION_EFFORT` in `.env` change it). Server-side fallback to another model is enabled, so a busy model doesn't fail the upload.
- With a key set, prescription images are sent to the Anthropic API to be read. If the AI call fails, the app falls back to local OCR for images.
- `server/.env` is git-ignored. Never commit your key.

### Pharmacy sign-up map search (optional Google key)

Pharmacy owners register at `/register-store`: they search their area (for example "Bhosari, Pune"), pick their shop from the map, and the name, address and location are filled in for them.

- With no key, the search uses free **OpenStreetMap** data (Nominatim + Overpass). This works out of the box, but some areas have fewer shops mapped. When the public map servers are busy, the app shows a shorter list and says so.
- For fuller results, put a Google Maps Platform key with **Places API (New)** enabled in `server/.env` as `GOOGLE_MAPS_API_KEY=...`. Google results are then shown on an embedded Google map, as Google's terms require. Places Text Search is a paid API with a monthly free allowance, so set a budget alert in Google Cloud.
- If a shop isn't on the map, the owner adds it manually and drops a pin.

**Why we don't copy every pharmacy from the map into our database:** listings are looked up live and only cached in memory for 30 minutes. A store is saved only when its owner registers it, together with its map ID, so the same shop can't be claimed twice. Google's terms allow keeping place IDs but not bulk copies of listing data, and unclaimed listings would be misleading anyway: they have no prices, no stock and nobody to accept orders.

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
- Search by brand, salt or category, with live suggestions as you type. Typos are tolerated ("azithrall" finds Azithral). Sort by price or discount, and filter to in-stock or no-prescription items.
- Medicine page: price at every nearby store, cheapest first, plus **cheaper substitutes with the same composition** (such as generics).
- **Prescription upload** (take a photo, pick from the gallery, or upload a PDF):
  - With AI reading on, a vision model reads handwritten or printed prescriptions. It returns each medicine with strength, form, dosage and duration, plus the doctor, patient and date, and flags anything it couldn't read clearly.
  - Without it, local OCR reads printed text.
  - Either way, names are matched to the catalog, and dosage like "1-0-1 x 5 days" or "BD for 30 days" works out how many strips to buy. Hard-to-read items are marked "please check", and everything stays editable.
  - Every nearby pharmacy is then ranked for the *whole list*: how many items it has, total price, delivery time. You can optionally allow same-salt substitutes.
  - Click "Try a sample" to see this without a real prescription.
  - Large phone photos are resized in the browser before upload.
- **Saved prescriptions** (Account page): view them, refill one in a tap, or delete it.
- Cart from one pharmacy at a time, as on Swiggy/Zomato. Live bill from the server, with free delivery above ₹299.
- Rx-only medicines can't be ordered without an attached prescription.
- Cart prices stay in sync with the server: if a pharmacy changes a price, the cart updates and says so.
- Live order tracking: placed → accepted → packed → out for delivery → delivered. If a pharmacy rejects an order, you see its reason.
- **Reorder** any past order in one tap, rate delivered orders (stars + review, which feed the store rating), call the pharmacy, or get directions.
- Account page: edit your name and default delivery address.
- Mobile layout with an app-style bottom tab bar.

**Pharmacy partners** (`/register-store`, then `/partner`)
- **Register your pharmacy in about 5 minutes:**
  1. Search your area or use GPS, then pick your shop from the map list (or type its name to filter). Shops already on MedCart are marked, so the same shop can't be registered twice.
  2. Confirm the details that came from the map, add your drug licence number, hours and a store-wide discount on MRP, and adjust the pin. A Google Maps view lets you check the spot.
  3. Tick what you stock. The medicines most pharmacies carry are already ticked and priced from your discount. Search the catalog, untick what you don't sell, or add products the catalog doesn't have.
  New stores go live straight away with a "New on MedCart" badge. Their licence shows as pending until it's verified, which is when the "Licence verified" badge appears.
- **Bulk update:** set a store-wide discount and re-price everything in one go. Upload a photo or PDF of a distributor bill, or a CSV from billing software (Marg, Busy, Tally, Excel). It's read by AI (or OCR for printed bills), matched to the catalog, and shown for review before stock is added or replaced. A CSV template is included.
- Manage inventory: add products from the shared catalog, set your price (capped at MRP) and stock, and create catalog items that are missing.
- Incoming orders refresh on their own, with a chime and a tab-title badge when a new one arrives. View the customer's prescription, then accept, pack, dispatch and deliver, or reject with a reason the customer sees. Stock is deducted on order and put back on reject or cancel.
- Low-stock filter and warnings in inventory. Customer ratings and reviews show on completed orders.

## Architecture

```
client/  React 19 + Vite + React Router         (port 5173, proxies /api to the server)
server/  Node + Express 5 + SQLite (node:sqlite) (port 4000)
         Claude vision (Anthropic SDK) for handwritten prescriptions, tesseract.js OCR as the local fallback
```

```
server/src/
  index.js              app setup, error handling, serves client/dist in production
  db.js                 schema (users, stores, medicines, inventory, prescriptions, orders, order_items, order_events)
  seed.js               demo pharmacies, catalog, per-store prices
  lib/geo.js            distance (haversine), ETA, delivery fee, demo areas
  lib/pricing.js        nearby stores, cheapest offers, server-side cart pricing
  lib/matcher.js        OCR text or AI output -> catalog medicines (fuzzy match, strength, dosage -> qty)
  lib/vision.js         AI prescription reading (structured output: medicines, dosage, doctor, confidence)
  lib/ocr.js            Tesseract wrapper (fallback)
  lib/places.js         pharmacy lookup for sign-up: Google Places (New) or OpenStreetMap, cached in memory
  lib/stockImport.js    distributor bill / CSV rows -> catalog medicines with quantities
  routes/catalog.js     /stores, /medicines/search, /medicines/:id (offers + substitutes)
  routes/prescriptions.js  upload + AI/OCR, saved prescriptions & refills, quote the whole list across stores
  routes/orders.js      preview bill, checkout, my orders, tracking, cancel, rate, reorder
  routes/partners.js    sign-up: map search, starter medicine list, register (claim) a pharmacy
  routes/owner.js       partner: stores, inventory, discount, bill/CSV import, catalog additions, order status
client/src/
  context/AppContext.jsx  auth, location, cart (one store at a time)
  components/MapView.jsx  Leaflet + OpenStreetMap tiles (loaded only on the sign-up page)
  pages/                  Home, Search, Medicine, Store, Prescription, Cart, Orders, OrderDetail, Account, Login,
                          Partner, RegisterStore
```

**Data model in one line:** a shared `medicines` catalog (with `generic_name` = salt + strength, which is how substitutes are found), plus an `inventory(store_id, medicine_id, price, stock)` table, which is each shop's own price list. Every price comparison is a query over `inventory`.

**Prices are never trusted from the browser.** Checkout re-prices the cart, checks stock and delivery radius, and enforces the prescription rule on the server inside a transaction.

Prescription images are private. Only the person who uploaded one, or the pharmacy fulfilling an order that uses it, can view it. Uploads are rate-limited, size-capped at 10 MB, and limited to images and PDFs. Logins expire after 30 days.

## Main API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/login` | phone + name login (demo, no OTP) |
| GET | `/api/stores?lat&lng` | pharmacies by distance |
| GET | `/api/stores/:id` | store + its inventory |
| GET | `/api/medicines/suggest?q` | autocomplete |
| GET | `/api/medicines/search?q&category&sort&available&otc&lat&lng` | search with lowest nearby price |
| GET | `/api/medicines/:id?lat&lng` | price at each store + substitutes |
| POST | `/api/prescriptions` | upload image/PDF → AI or OCR → detected medicines |
| GET | `/api/prescriptions` · `/api/prescriptions/:id` | saved prescriptions · reopen for refill |
| POST | `/api/prescriptions/parse` | detect medicines from typed text |
| POST | `/api/prescriptions/quote` | rank stores for a list of medicines |
| POST | `/api/orders/preview` · `/api/orders` | bill preview · place order |
| GET | `/api/orders/:id` | tracking |
| POST | `/api/orders/:id/rate` · GET `/api/orders/:id/reorder` | rate a delivered order · items for reorder |
| GET | `/api/partners/places?area&lat&lng&q` | pharmacies near an area, marked if already registered |
| GET | `/api/partners/starter-kit` | catalog with commonly stocked items pre-selected |
| POST | `/api/partners/register` | claim a pharmacy: details, licence, discount, starting stock |
| POST | `/api/owner/stores/:id/discount` | store-wide discount, optionally re-price everything |
| POST | `/api/owner/stores/:id/import` · `/import/apply` | read a bill photo/PDF/CSV · apply the reviewed stock |
| * | `/api/owner/...` | other partner dashboard APIs |

## Known limits of this MVP and next steps

1. **Real auth.** Use SMS OTP (MSG91, Twilio) and JWT or secure cookies.
2. **Payments.** Add UPI/cards through Razorpay or Cashfree. Only COD and UPI-on-delivery exist today.
3. **Delivery partners.** Add a rider app or role with assignment and live location, or integrate Dunzo/Porter/Shadowfax.
4. **Database.** Move to PostgreSQL + PostGIS for real geo queries at scale. The schema ports over directly.
5. **Compliance (India).** Add an admin screen to verify drug licences (new stores are saved as unverified today), have a pharmacist verify every Rx order, keep prescription records, and follow the e-pharmacy rules and DPDP Act for health data.
6. **Catalog.** Import a full medicine master (around 100k SKUs) instead of the 60 demo items, so bill imports match nearly every line. A direct sync with billing software (Marg, GoFrugal) would remove the CSV step.
7. **Push notifications** to customers and stores (web push or WhatsApp), so alerts arrive even when the tab is closed.
