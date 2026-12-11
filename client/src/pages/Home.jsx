import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api.js';
import StoreCard from '../components/StoreCard.jsx';
import { Icon, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { inr, pctOff } from '../utils.js';

const CATEGORY_EMOJI = {
  'Fever & Pain': '🌡️',
  Antibiotics: '💊',
  'Acidity & Digestion': '🫃',
  'Allergy, Cold & Cough': '🤧',
  Diabetes: '🩸',
  'Heart & BP': '❤️',
  Thyroid: '🦋',
  'Vitamins & Supplements': '🍊',
  'First Aid': '🩹',
  'Devices & Essentials': '🌡',
};

const POPULAR = ['Dolo 650', 'Pan 40', 'Azithral', 'Telma 40', 'Shelcal', 'Allegra'];

export default function Home() {
  const { meta, location } = useApp();
  const nav = useNavigate();
  const [stores, setStores] = useState(null);
  const [deals, setDeals] = useState([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!location) return;
    const lq = qs({ lat: location.lat, lng: location.lng });
    api(`/stores?${lq}`).then((d) => setStores(d.stores));
    api(`/medicines/search?${qs({ category: 'Heart & BP', lat: location.lat, lng: location.lng })}`).then((d) =>
      setDeals(d.results.filter((m) => m.min_price).sort((a, b) => pctOff(b.min_price, b.mrp) - pctOff(a.min_price, a.mrp)).slice(0, 4))
    );
  }, [location]);

  const nearby = stores?.filter((s) => s.deliverable && s.is_open) || [];

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <h1>Medicines from pharmacies near you, <span>delivered in minutes.</span></h1>
            <p>Compare prices across every local medical store, find cheaper generic substitutes, and order in one tap.</p>
            <form
              className="hero-search"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`);
              }}
            >
              <Icon name="search" size={20} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for Dolo 650, Pantoprazole, ORS…" autoFocus />
              <button className="btn btn-primary">Search</button>
            </form>
            <div className="popular">
              <span className="muted small">Popular:</span>
              {POPULAR.map((p) => (
                <Link key={p} to={`/search?q=${encodeURIComponent(p)}`} className="chip chip-sm">{p}</Link>
              ))}
            </div>
          </div>
          <Link to="/prescription" className="rx-cta">
            <div className="rx-cta-icon"><Icon name="file" size={30} /></div>
            <div>
              <h3>Have a prescription?</h3>
              <p>Upload a photo — we read the medicines and show which nearby pharmacy has all of them at the lowest total.</p>
              <span className="link-strong">Upload prescription <Icon name="chevron" size={14} /></span>
            </div>
          </Link>
        </div>
      </section>

      <div className="container">
        <section className="section">
          <h2>Shop by category</h2>
          <div className="cat-grid">
            {meta?.categories.map((c) => (
              <Link key={c} to={`/search?category=${encodeURIComponent(c)}`} className="cat">
                <span className="cat-emoji">{CATEGORY_EMOJI[c] || '💊'}</span>
                <span>{c}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <h2>Pharmacies delivering to {location?.label?.split(',')[0] || 'you'}</h2>
            {stores && <span className="muted">{nearby.length} open nearby</span>}
          </div>
          {!stores ? (
            <Spinner />
          ) : (
            <div className="store-grid">
              {stores.map((s) => <StoreCard key={s.id} store={s} />)}
            </div>
          )}
        </section>

        {deals.length > 0 && (
          <section className="section">
            <h2>Biggest savings on BP & heart medicines</h2>
            <div className="deal-grid">
              {deals.map((m) => (
                <Link key={m.id} to={`/medicine/${m.id}`} className="deal">
                  <div className="deal-off">{pctOff(m.min_price, m.mrp)}% OFF</div>
                  <div className="deal-name">{m.name}</div>
                  <div className="muted small">{m.generic_name}</div>
                  <div className="deal-price">{inr(m.min_price)} <s>{inr(m.mrp)}</s></div>
                  <div className="muted small">at {m.best_store?.name}</div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="section why">
          <div><Icon name="rupee" size={26} /><h3>Transparent prices</h3><p>See every pharmacy's price side by side. No more paying full MRP by default.</p></div>
          <div><Icon name="swap" size={26} /><h3>Generic substitutes</h3><p>Same salt, same strength, often 50–80% cheaper. We show them right next to the brand.</p></div>
          <div><Icon name="bike" size={26} /><h3>Fast local delivery</h3><p>Orders go straight to the neighbourhood store, packed and on the way in minutes.</p></div>
        </section>
      </div>
    </>
  );
}
