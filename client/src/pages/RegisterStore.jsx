// "Register your pharmacy": find the store on the map, confirm details, tick what you stock, go live.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import MapView from '../components/MapView.jsx';
import { Icon, RxBadge, SkeletonList, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { inr } from '../utils.js';
import { NewMedicineForm } from './Partner.jsx';

const STEPS = ['Find your pharmacy', 'Confirm details', 'Pick what you stock'];
const START_URL = '/register-store?start=1';

/** Same rounding as the server: MRP minus discount, to the nearest 50 paise. */
export const discounted = (mrp, pct) => Math.min(mrp, Math.max(0.5, Math.round(mrp * (1 - (Number(pct) || 0) / 100) * 2) / 2));

/** Keyless Google Maps embed, with a hint underneath in case the frame is blocked. */
function GoogleMapEmbed({ q, zoom, className = '' }) {
  return (
    <div className={`map gmap-wrap ${className}`}>
      <span className="muted small">Loading Google Maps… If it stays empty, use the Google Maps link below.</span>
      <iframe title="Google Maps" loading="lazy" src={`https://maps.google.com/maps?q=${q}&z=${zoom}&output=embed`} />
    </div>
  );
}

function Landing() {
  const { user } = useApp();
  const nav = useNavigate();
  const start = () => nav(user ? START_URL : `/login?role=partner&next=${encodeURIComponent(START_URL)}`);
  const invite = `https://wa.me/?text=${encodeURIComponent(
    `Customers near you are ordering medicines on MedCart. List your pharmacy free in 5 minutes: ${window.location.origin}/register-store`
  )}`;

  return (
    <>
      <section className="hero reg-hero">
        <div className="container hero-inner">
          <div className="reg-hero-copy">
            <span className="eyebrow"><Icon name="store" size={14} /> For pharmacies</span>
            <h1>Bring your medical store online <span>in 5 minutes</span></h1>
            <p>Customers in your area compare prices and order on MedCart. Find your store on the map, tick the medicines you keep, and start receiving orders on your phone.</p>
            <div className="row-gap">
              <button className="btn btn-primary btn-lg" onClick={start}>Find my pharmacy <Icon name="chevron" size={16} /></button>
              {user?.role === 'store_owner' && <Link to="/partner" className="btn btn-ghost btn-lg">Partner dashboard</Link>}
            </div>
          </div>
          <div className="reg-hero-art" aria-hidden="true">
            <div className="reg-mock card">
              <div className="reg-mock-map"><span className="map-pin own" /><span className="map-pin default p2" /><span className="map-pin default p3" /></div>
              <div className="pad">
                <b>Your Medical Store</b>
                <div className="muted small">Your area · 0.4 km</div>
                <div className="btn btn-primary btn-sm mt-s">This is my pharmacy</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="container page">
        <section className="reg-how">
          {[
            ['map', 'Find your store', 'Search your area, like “Bhosari, Pune”. We look it up on the map, so name, address and location are filled in for you.'],
            ['shield', 'Confirm your licence', 'Add your drug licence number, opening hours and a store-wide discount on MRP.'],
            ['check', 'Tick what you stock', 'The medicines most pharmacies keep are already ticked. Untick, add more, or create products we don’t have yet.'],
            ['bell', 'Get orders', 'Orders arrive in your partner dashboard with a sound alert. Accept, pack and deliver.'],
          ].map(([icon, title, text], i) => (
            <div key={title} className="card pad reg-step">
              <div className="reg-step-num">{i + 1}</div>
              <Icon name={icon} size={22} />
              <h3>{title}</h3>
              <p className="muted small">{text}</p>
            </div>
          ))}
        </section>

        <section className="section why">
          <div><Icon name="rupee" size={26} /><h3>You set the prices</h3><p>One discount for the whole store, or your own price per product. Change it any time.</p></div>
          <div><Icon name="sparkle" size={26} /><h3>Stock from your bills</h3><p>Upload a photo of a distributor bill or a CSV from your billing software, and we update quantities for you.</p></div>
          <div><Icon name="pin" size={26} /><h3>Customers next door</h3><p>Shoppers within a few kilometres see your store, your prices and your delivery time.</p></div>
        </section>

        <div className="card pad reg-invite">
          <div className="grow">
            <b>Know a pharmacy that should be on MedCart?</b>
            <div className="muted small">Send them this page. More stores nearby means better prices for everyone.</div>
          </div>
          <a className="btn btn-ghost" href={invite} target="_blank" rel="noreferrer">Invite on WhatsApp</a>
        </div>
      </div>
    </>
  );
}

function StepBar({ step }) {
  return (
    <ol className="wizard-steps">
      {STEPS.map((s, i) => (
        <li key={s} className={i < step ? 'done' : i === step ? 'current' : ''}>
          <span className="ws-dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
          <span className="ws-label">{s}</span>
        </li>
      ))}
    </ol>
  );
}

// search state lives in the wizard, so going Back keeps the results
function FindStep({ onPick, find, setFind }) {
  const { meta, location } = useApp();
  const { area, name, data } = find;
  const setArea = (v) => setFind((f) => ({ ...f, area: v }));
  const setName = (v) => setFind((f) => ({ ...f, name: v }));
  const setData = (v) => setFind((f) => ({ ...f, data: v }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [active, setActive] = useState(null);

  async function search(params) {
    setLoading(true);
    setError(null);
    setActive(null);
    try {
      const d = await api(`/partners/places?${qs(params)}`);
      setData(d);
      if (params.area) setArea(params.area);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  const searchArea = (a) => a.trim() && search({ area: a.trim() });
  const useGps = () =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition(
          (p) => search({ lat: p.coords.latitude.toFixed(5), lng: p.coords.longitude.toFixed(5), area: '' }),
          () => setError('Location permission was denied. Type your area instead.'),
          { timeout: 10000 }
        )
      : setError('Your browser cannot share location. Type your area instead.');

  const filtered = useMemo(() => {
    const f = name.trim().toLowerCase();
    return (data?.places || []).filter((p) => !f || `${p.name} ${p.address}`.toLowerCase().includes(f));
  }, [data, name]);
  const markers = useMemo(
    () => filtered.map((p) => ({ id: p.source_id, lat: p.lat, lng: p.lng, title: p.name, state: p.store_id ? 'registered' : p.source_id === active ? 'active' : 'default' })),
    [filtered, active]
  );
  const activePlace = filtered.find((p) => p.source_id === active);
  const manual = () =>
    onPick({
      source: 'manual',
      name: name.trim(),
      lat: data?.center.lat ?? location?.lat ?? 18.5204,
      lng: data?.center.lng ?? location?.lng ?? 73.8567,
      area: data?.center.area || '',
      city: data?.center.city || 'Pune',
      pincode: data?.center.pincode || '',
    });

  useEffect(() => {
    if (active) document.getElementById(`place-${active}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [active]);

  return (
    <div className="card pad">
      <h2>Where is your pharmacy?</h2>
      <p className="muted small">Search your area and pick your store from the list or the map.</p>
      <form className="find-bar" onSubmit={(e) => { e.preventDefault(); searchArea(area); }}>
        <div className="input-icon grow">
          <Icon name="pin" size={16} />
          <input value={area} onChange={(e) => setArea(e.target.value)} placeholder="Area and city, e.g. Bhosari, Pune" aria-label="Area" autoFocus />
        </div>
        <button className="btn btn-primary" disabled={loading || !area.trim()}>Search</button>
        <button type="button" className="btn btn-ghost" onClick={useGps} disabled={loading}><Icon name="locate" size={16} /> Use my location</button>
      </form>
      <div className="chips chips-tight">
        {meta?.areas.map((a) => (
          <button key={a.label} className="chip chip-sm" onClick={() => searchArea(a.label)} disabled={loading}>{a.label.replace(', Pune', '')}</button>
        ))}
      </div>

      {error && <div className="note error"><Icon name="alert" size={16} /> {error}</div>}
      {loading && <Spinner label="Looking up pharmacies on the map…" />}

      {!loading && data && (
        <>
          <div className="find-head">
            <div>
              <b>{data.places.length} pharmacies near {data.center.label}</b>
              <div className="muted small">{data.attribution}</div>
            </div>
            <div className="input-icon find-filter">
              <Icon name="search" size={16} />
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Type your store name" aria-label="Store name" />
            </div>
          </div>
          {data.warning && <div className="note warn"><Icon name="alert" size={16} /> {data.warning}</div>}

          <div className="find-layout">
            <div className="place-list">
              {filtered.length === 0 && (
                <div className="empty small">
                  <p>No pharmacy {name ? <>called “{name}”</> : ''} found here.</p>
                  {name.trim().length >= 3 && (
                    <button className="btn btn-ghost btn-sm" onClick={() => search({ area: data.center.label, lat: data.center.lat, lng: data.center.lng, q: name.trim() })}>
                      Search wider for “{name.trim()}”
                    </button>
                  )}
                </div>
              )}
              {filtered.map((p, i) => (
                <div
                  key={p.source_id}
                  id={`place-${p.source_id}`}
                  className={`place-row ${active === p.source_id ? 'active' : ''} ${p.store_id ? 'taken' : ''}`}
                  onClick={() => setActive(p.source_id)}
                >
                  <span className="place-num">{p.store_id ? <Icon name="check" size={13} /> : i + 1}</span>
                  <div className="grow">
                    <div className="med-name">{p.name}</div>
                    <div className="muted small">{p.address || 'Address not on the map yet'} · {p.distance_km} km</div>
                    {p.phone && <div className="muted small">{p.phone}</div>}
                  </div>
                  {p.store_id ? (
                    <Link to={`/store/${p.store_id}`} className="badge badge-best" onClick={(e) => e.stopPropagation()}>On MedCart</Link>
                  ) : (
                    <button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); onPick(p); }}>This is mine</button>
                  )}
                </div>
              ))}
            </div>
            <div className="find-map">
              {data.source === 'google' ? (
                // Google's terms: show Google results on a Google map
                <GoogleMapEmbed
                  q={activePlace ? `${activePlace.lat},${activePlace.lng}` : encodeURIComponent(`pharmacy near ${data.center.label}`)}
                  zoom={activePlace ? 17 : 14}
                />
              ) : (
                <MapView
                  center={activePlace ? { lat: activePlace.lat, lng: activePlace.lng } : data.center}
                  zoom={activePlace ? 16 : 14}
                  markers={markers}
                  onMarkerClick={setActive}
                />
              )}
              {activePlace && (
                <a className="link-strong small" href={activePlace.maps_url} target="_blank" rel="noreferrer"><Icon name="map" size={14} /> Open {activePlace.name} in Google Maps</a>
              )}
            </div>
          </div>
        </>
      )}

      <div className="find-manual">
        <Icon name="plus" size={16} />
        <span className="grow">Can’t find your pharmacy? New stores often aren’t on the map yet.</span>
        <button className="btn btn-ghost btn-sm" onClick={manual}>Add it manually</button>
      </div>
    </div>
  );
}

function DetailsStep({ form, setForm, place, onBack, onNext }) {
  const [view, setView] = useState('pin');
  const [touched, setTouched] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const problems = [
    !form.name.trim() && 'Pharmacy name',
    !form.address.trim() && 'Address',
    form.license_no.trim().length < 5 && 'Drug licence number',
    !/^\d{10}$/.test(form.phone.replace(/\D/g, '').slice(-10)) && 'Store phone',
  ].filter(Boolean);
  const bad = (label) => touched && problems.includes(label);
  const next = (e) => {
    e.preventDefault();
    setTouched(true);
    if (!problems.length) onNext();
  };
  const pin = { lat: Number(form.lat), lng: Number(form.lng) };

  return (
    <form className="details-layout" onSubmit={next} noValidate>
      <div className="card pad grid-form">
        <div className="span2">
          <h2>Confirm your store details</h2>
          {place.source !== 'manual' ? (
            <div className="note"><Icon name="map" size={16} /> Filled in from {place.source === 'google' ? 'Google Maps' : 'OpenStreetMap'}. Fix anything that’s out of date.</div>
          ) : (
            <p className="muted small">Fill in your store details and drop the pin on your shop.</p>
          )}
        </div>
        <label className={`field span2 ${bad('Pharmacy name') ? 'invalid' : ''}`}><span>Pharmacy name *</span><input value={form.name} onChange={set('name')} /></label>
        <label className={`field span2 ${bad('Address') ? 'invalid' : ''}`}><span>Shop address *</span><input value={form.address} onChange={set('address')} placeholder="Shop no., building, street, landmark" /></label>
        <label className="field"><span>Area</span><input value={form.area} onChange={set('area')} /></label>
        <label className="field"><span>City</span><input value={form.city} onChange={set('city')} /></label>
        <label className="field"><span>Pincode</span><input value={form.pincode} onChange={set('pincode')} inputMode="numeric" maxLength={6} /></label>
        <label className={`field ${bad('Store phone') ? 'invalid' : ''}`}><span>Store phone (for order calls) *</span><input value={form.phone} onChange={set('phone')} inputMode="tel" /></label>
        <label className={`field span2 ${bad('Drug licence number') ? 'invalid' : ''}`}>
          <span>Drug licence number (Form 20 / 21) *</span>
          <input value={form.license_no} onChange={set('license_no')} placeholder="e.g. MH-PZ4-123456" />
          <small className="muted">Shown on your store page. We verify it before adding the “Licence verified” badge.</small>
        </label>
        <label className="field"><span>Opens at</span><input type="time" value={form.open_time} onChange={set('open_time')} /></label>
        <label className="field"><span>Closes at</span><input type="time" value={form.close_time} onChange={set('close_time')} /></label>
        <label className="field"><span>Packing time (minutes)</span><input value={form.prep_mins} onChange={set('prep_mins')} inputMode="numeric" /></label>
        <label className="field">
          <span>Store-wide discount on MRP: <b>{form.discount_pct}%</b></span>
          <input type="range" min="0" max="30" step="1" value={form.discount_pct} onChange={set('discount_pct')} />
          <small className="muted">A ₹100 product sells at {inr(discounted(100, form.discount_pct))}. You can change any price later.</small>
        </label>
        {touched && problems.length > 0 && <div className="note error span2">Please fill in: {problems.join(', ')}</div>}
      </div>

      <div className="card pad loc-card">
        <div className="section-head">
          <h3>Shop location</h3>
          <div className="seg seg-inline">
            <button type="button" className={view === 'pin' ? 'active' : ''} onClick={() => setView('pin')}>Adjust pin</button>
            <button type="button" className={view === 'google' ? 'active' : ''} onClick={() => setView('google')}>Google Maps</button>
          </div>
        </div>
        {view === 'pin' ? (
          <>
            <MapView
              className="map-sm"
              center={pin}
              zoom={17}
              pin={pin}
              onPinMove={(lat, lng) => setForm((f) => ({ ...f, lat: lat.toFixed(6), lng: lng.toFixed(6) }))}
              onMapClick={(lat, lng) => setForm((f) => ({ ...f, lat: lat.toFixed(6), lng: lng.toFixed(6) }))}
            />
            <p className="muted small">Drag the pin (or tap the map) to your shop’s entrance, so delivery distances are right.</p>
          </>
        ) : (
          <GoogleMapEmbed className="map-sm" q={`${pin.lat},${pin.lng}`} zoom={18} />
        )}
        <a className="link-strong small" href={`https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`} target="_blank" rel="noreferrer">
          <Icon name="map" size={14} /> Check this spot in Google Maps
        </a>
      </div>

      <div className="wizard-foot span-all">
        <button type="button" className="btn btn-ghost" onClick={onBack}>Back</button>
        <button className="btn btn-primary">Next: pick medicines <Icon name="chevron" size={16} /></button>
      </div>
    </form>
  );
}

function StockStep({ form, kit, setKit, selected, setSelected, stock, setStock, onBack, onSubmit, saving, error }) {
  const { meta } = useApp();
  const [filter, setFilter] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const map = new Map();
    for (const m of kit || []) {
      if (onlySelected && !selected.has(m.id)) continue;
      if (f && !`${m.name} ${m.generic_name}`.toLowerCase().includes(f)) continue;
      if (!map.has(m.category)) map.set(m.category, []);
      map.get(m.category).push(m);
    }
    return [...map.entries()];
  }, [kit, filter, onlySelected, selected]);

  if (!kit) return <div className="card pad"><SkeletonList rows={6} /></div>;
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const setMany = (ids, on) => setSelected((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });

  return (
    <div className="card stock-card">
      <div className="pad stock-head">
        <div className="grow">
          <h2>What do you keep in stock?</h2>
          <p className="muted small">We’ve ticked the medicines most pharmacies keep. Untick what you don’t sell. Prices are MRP minus your {form.discount_pct}% discount.</p>
        </div>
        <div className="row-gap">
          <button className="btn btn-ghost btn-sm" onClick={() => setMany(kit.map((m) => m.id), true)}>Select all</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      </div>
      <div className="stock-tools">
        <div className="input-icon grow">
          <Icon name="search" size={16} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search medicines, e.g. Dolo or paracetamol" />
        </div>
        <label className="toggle-chip"><input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> Only ticked</label>
        <button className="btn btn-ghost btn-sm" onClick={() => setShowNew((s) => !s)}><Icon name="plus" size={14} /> Product not listed</button>
      </div>
      {showNew && meta && (
        <div className="pad new-product">
          <b>Add a product to the MedCart catalog</b>
          <NewMedicineForm
            categories={meta.categories}
            onSubmit={async (f) => {
              if (!f.name.trim() || !f.generic_name.trim() || !(parseFloat(f.mrp) > 0)) throw new Error('Name, composition and MRP are required');
              return { ...f, id: `new-${Date.now()}`, mrp: parseFloat(f.mrp), pending: true };
            }}
            onCreated={(m) => {
              setKit((k) => [...k, { ...m, store_count: 0, suggested: false }]);
              setSelected((s) => new Set(s).add(m.id));
              setShowNew(false);
            }}
          />
        </div>
      )}

      <div className="kit">
        {groups.length === 0 && <div className="empty small">Nothing matches “{filter}”. Use “Product not listed” to add it.</div>}
        {groups.map(([cat, meds]) => {
          const on = meds.filter((m) => selected.has(m.id)).length;
          return (
            <section key={cat} className="kit-group">
              <div className="kit-group-head">
                <b>{cat}</b> <span className="muted small">{on}/{meds.length}</span>
                <button className="link-btn small" onClick={() => setMany(meds.map((m) => m.id), on < meds.length)}>{on < meds.length ? 'Tick all' : 'Untick all'}</button>
              </div>
              <div className="kit-grid">
                {meds.map((m) => (
                  <label key={m.id} className={`kit-item ${selected.has(m.id) ? 'on' : ''}`}>
                    <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} />
                    <div className="grow">
                      <div className="kit-name">{m.name} {!!m.rx_required && <RxBadge />}</div>
                      <div className="muted small">{m.generic_name}</div>
                    </div>
                    <div className="kit-price">
                      <b>{inr(discounted(m.mrp, form.discount_pct))}</b>
                      <s className="muted small">{inr(m.mrp)}</s>
                    </div>
                  </label>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <div className="wizard-foot sticky-foot">
        <button className="btn btn-ghost" onClick={onBack} disabled={saving}>Back</button>
        <label className="stock-qty">Starting stock of each <input className="num" value={stock} onChange={(e) => setStock(e.target.value)} inputMode="numeric" /></label>
        <div className="grow muted small right">{selected.size} products · update exact stock later from a bill photo</div>
        {error && <div className="note error">{error}</div>}
        <button className="btn btn-primary" onClick={onSubmit} disabled={saving}>{saving ? 'Registering…' : 'Register pharmacy'}</button>
      </div>
    </div>
  );
}

function Done({ result, form }) {
  return (
    <div className="card pad center reg-done">
      <div className="done-icon"><Icon name="check" size={34} /></div>
      <h1>{result.store.name} is on MedCart</h1>
      <p className="muted">
        {result.items} products listed at {Number(form.discount_pct)}% off MRP. Customers near {result.store.area || 'your store'} can now find and order from you.
      </p>
      <div className="note warn left"><Icon name="shield" size={16} /> Licence {result.store.license_no} is pending verification. The “Licence verified” badge appears on your store page once it’s checked.</div>
      <div className="reg-next">
        <div><Icon name="bell" size={18} /><span>Keep the partner dashboard open to hear new orders.</span></div>
        <div><Icon name="camera" size={18} /><span>Upload a distributor bill under <b>Bulk update</b> to set exact stock.</span></div>
        <div><Icon name="rupee" size={18} /><span>Fine-tune any price under <b>Inventory &amp; prices</b>.</span></div>
      </div>
      <div className="row-gap center mt">
        <Link to="/partner" className="btn btn-primary">Open partner dashboard</Link>
        <Link to={`/store/${result.store.id}`} className="btn btn-ghost">See your store page</Link>
      </div>
    </div>
  );
}

function Wizard() {
  const { user, setUser, showToast } = useApp();
  const [step, setStep] = useState(0);
  const [place, setPlace] = useState(null);
  const [find, setFind] = useState({ area: '', name: '', data: null });
  const [form, setForm] = useState(null);
  const [kit, setKit] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [stock, setStock] = useState('20');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api('/partners/starter-kit').then((d) => {
      setKit(d.medicines);
      setSelected(new Set(d.medicines.filter((m) => m.suggested).map((m) => m.id)));
    });
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  function pick(p) {
    setPlace(p);
    setForm({
      name: p.name || '',
      address: p.address || '',
      area: p.area || (p.address || '').split(',').pop().trim() || '',
      city: p.city || 'Pune',
      pincode: p.pincode || '',
      phone: (p.phone || '').replace(/^\+91\s*/, '') || user.phone,
      license_no: '',
      open_time: '09:00',
      close_time: '22:00',
      prep_mins: '10',
      discount_pct: '10',
      lat: Number(p.lat).toFixed(6),
      lng: Number(p.lng).toFixed(6),
    });
    setError(null);
    setStep(1);
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const d = await api('/partners/register', {
        method: 'POST',
        body: {
          ...form,
          is_open: true,
          source: place.source,
          source_id: place.source_id,
          default_stock: stock,
          medicine_ids: [...selected].filter((id) => typeof id === 'number'),
          new_medicines: kit.filter((m) => m.pending && selected.has(m.id)),
        },
      });
      setUser({ ...user, role: 'store_owner' });
      setResult(d);
      window.scrollTo({ top: 0 });
      showToast(`${d.store.name} registered`);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) setStep(0);
    } finally {
      setSaving(false);
    }
  }

  if (result) return <div className="container page narrow"><Done result={result} form={form} /></div>;
  return (
    <div className="container page mid">
      <h1 className="page-title">Register your pharmacy</h1>
      <StepBar step={step} />
      {error && step === 0 && <div className="note error">{error}</div>}
      {step === 0 && <FindStep onPick={pick} find={find} setFind={setFind} />}
      {step === 1 && <DetailsStep form={form} setForm={setForm} place={place} onBack={() => setStep(0)} onNext={() => setStep(2)} />}
      {step === 2 && (
        <StockStep
          form={form}
          kit={kit}
          setKit={setKit}
          selected={selected}
          setSelected={setSelected}
          stock={stock}
          setStock={setStock}
          onBack={() => setStep(1)}
          onSubmit={submit}
          saving={saving}
          error={error}
        />
      )}
    </div>
  );
}

export default function RegisterStore() {
  const { user, authReady } = useApp();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const starting = params.get('start') === '1';

  useEffect(() => {
    if (starting && authReady && !user) nav(`/login?role=partner&next=${encodeURIComponent(START_URL)}`, { replace: true });
  }, [starting, authReady, user, nav]);

  if (!starting) return <Landing />;
  if (!authReady || !user) return <Spinner />;
  return <Wizard />;
}
