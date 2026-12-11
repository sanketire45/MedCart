// Upload prescription -> review detected medicines -> compare pharmacies for the whole list.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api.js';
import { Empty, GenericBadge, Icon, QtyStepper, RxBadge, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { inr, makeSamplePrescription } from '../utils.js';

function MedicinePicker({ onPick }) {
  const { location } = useApp();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => {
      api(`/medicines/search?${qs({ q, lat: location?.lat, lng: location?.lng })}`).then((d) => setResults(d.results.slice(0, 6)));
    }, 250);
    return () => clearTimeout(t);
  }, [q, location]);
  return (
    <div className="picker">
      <div className="input-icon">
        <Icon name="plus" size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a medicine the scan missed…" />
      </div>
      {results.length > 0 && (
        <div className="picker-menu">
          {results.map((m) => (
            <button key={m.id} onClick={() => { onPick(m); setQ(''); }}>
              <b>{m.name}</b> <span className="muted small">{m.generic_name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Prescription() {
  const { location, addItems } = useApp();
  const nav = useNavigate();
  const fileInput = useRef(null);
  const [step, setStep] = useState('upload');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [rx, setRx] = useState(null); // { id, text, ocrError, unmatched }
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const [allowSubs, setAllowSubs] = useState(false);
  const [quotes, setQuotes] = useState(null);
  const [openQuote, setOpenQuote] = useState(null);

  const toItems = (parsed) =>
    parsed.items.map((it) => ({ medicine: it.medicine, qty: it.qty, dosage: it.dosage, line: it.line, confidence: it.confidence, substitutes: it.substitutes }));

  async function upload(file) {
    if (!file) return;
    setError(null);
    setPreview(URL.createObjectURL(file));
    setBusy(true);
    setStep('reading');
    try {
      const form = new FormData();
      form.append('file', file);
      const d = await api('/prescriptions', { method: 'POST', form });
      setRx(d);
      setText(d.text);
      setItems(toItems(d));
      setShowText(!d.items.length);
      setStep('review');
    } catch (e) {
      setError(e.message);
      setStep('upload');
    } finally {
      setBusy(false);
    }
  }

  async function reparse() {
    setBusy(true);
    const d = await api('/prescriptions/parse', { method: 'POST', body: { text } }).finally(() => setBusy(false));
    setItems(toItems(d));
    setRx((r) => ({ ...r, unmatched: d.unmatched }));
  }

  async function findStores() {
    setBusy(true);
    setError(null);
    try {
      const d = await api('/prescriptions/quote', {
        method: 'POST',
        body: { items: items.map((i) => ({ medicine_id: i.medicine.id, qty: i.qty })), lat: location.lat, lng: location.lng, allow_substitutes: allowSubs },
      });
      setQuotes(d.quotes);
      setOpenQuote(d.quotes[0]?.store.id ?? null);
      setStep('stores');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function orderFrom(q) {
    addItems(
      q.store,
      q.lines.map((l) => ({ medicine_id: l.medicine_id, name: l.name, pack_size: l.pack_size, mrp: l.mrp, price: l.price, qty: l.qty, rx_required: l.rx_required })),
      { prescriptionId: rx.id, replace: true }
    );
    nav('/cart');
  }

  const update = (idx, patch) => setItems((list) => list.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  const remove = (idx) => setItems((list) => list.filter((_, i) => i !== idx));

  return (
    <div className="container page narrow">
      <h1 className="page-title">Order with prescription</h1>
      <div className="steps">
        {['Upload', 'Review medicines', 'Choose pharmacy'].map((s, i) => {
          const cur = { upload: 0, reading: 0, review: 1, stores: 2 }[step];
          return <div key={s} className={`step ${i === cur ? 'current' : ''} ${i < cur ? 'done' : ''}`}><span>{i < cur ? '✓' : i + 1}</span>{s}</div>;
        })}
      </div>
      {error && <div className="note error">{error}</div>}

      {(step === 'upload' || step === 'reading') && (
        <div className="card pad">
          {step === 'reading' ? (
            <div className="reading">
              {preview && <img src={preview} alt="Prescription" className="rx-preview" />}
              <Spinner label="Reading your prescription… (first scan downloads the OCR model, may take ~20s)" />
            </div>
          ) : (
            <>
              <div
                className="dropzone"
                onClick={() => fileInput.current.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files[0]); }}
              >
                <Icon name="upload" size={36} />
                <h3>Upload a photo of your prescription</h3>
                <p className="muted">Drag & drop, or click to choose · JPG, PNG, WEBP up to 8 MB</p>
                <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => upload(e.target.files[0])} />
              </div>
              <div className="or">or</div>
              <div className="center">
                <button className="btn btn-ghost" onClick={async () => upload(await makeSamplePrescription())}>
                  Try with a sample prescription
                </button>
              </div>
              <ul className="rx-tips muted small">
                <li><Icon name="shield" size={14} /> Your prescription is only shared with the pharmacy you order from.</li>
                <li><Icon name="check" size={14} /> Printed prescriptions scan best. For handwriting, review and add medicines manually.</li>
              </ul>
            </>
          )}
        </div>
      )}

      {step === 'review' && (
        <div className="rx-review">
          <div className="card pad">
            <div className="section-head">
              <h2>We found {items.length} {items.length === 1 ? 'medicine' : 'medicines'}</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => { setStep('upload'); setItems([]); }}>Upload another</button>
            </div>
            {rx?.ocrError && <div className="note warn">{rx.ocrError}</div>}
            {items.length === 0 && <Empty title="No medicines detected">Edit the scanned text below or add medicines manually.</Empty>}
            <div className="list">
              {items.map((it, idx) => (
                <div key={it.medicine.id} className="rx-item">
                  <div className="grow">
                    <div className="med-name">{it.medicine.name} {!!it.medicine.rx_required && <RxBadge />} {!!it.medicine.is_generic && <GenericBadge />}</div>
                    <div className="muted small">{it.medicine.generic_name} · {it.medicine.pack_size}</div>
                    {it.line && <div className="read-as small">Read as: “{it.line}”{it.confidence < 0.95 && <span className="badge badge-warn">check</span>}</div>}
                    {it.dosage?.text && <div className="small dosage">Dosage: {it.dosage.text}</div>}
                    {it.substitutes?.length > 0 && (
                      <div className="sub-hint small">
                        <Icon name="swap" size={13} /> Cheaper same-composition option: <b>{it.substitutes[0].name}</b> (MRP {inr(it.substitutes[0].mrp)} vs {inr(it.medicine.mrp)})
                        <button className="link-btn" onClick={() => update(idx, { medicine: it.substitutes[0], substitutes: [], line: null })}>Swap</button>
                      </div>
                    )}
                  </div>
                  <QtyStepper qty={it.qty} onChange={(q) => (q <= 0 ? remove(idx) : update(idx, { qty: q }))} />
                  <button className="icon-btn" onClick={() => remove(idx)} aria-label="Remove"><Icon name="trash" size={16} /></button>
                </div>
              ))}
            </div>
            {rx?.unmatched?.length > 0 && (
              <div className="note warn small">
                Couldn't identify: {rx.unmatched.map((u) => `“${u}”`).join(', ')}. Add them using the search below.
              </div>
            )}
            <MedicinePicker
              onPick={(m) => !items.some((i) => i.medicine.id === m.id) && setItems((l) => [...l, { medicine: m, qty: 1, substitutes: [] }])}
            />
            <button className="link-btn small mt-s" onClick={() => setShowText((s) => !s)}>{showText ? 'Hide' : 'Show / edit'} scanned text</button>
            {showText && (
              <div className="scan-text">
                <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type medicines one per line, e.g. Tab Dolo 650 1-0-1 x 5 days" />
                <button className="btn btn-ghost btn-sm" onClick={reparse} disabled={busy}>Re-detect medicines from text</button>
              </div>
            )}
          </div>
          <aside className="card pad rx-side">
            {preview && <img src={preview} alt="Your prescription" className="rx-preview" />}
            <label className="toggle">
              <input type="checkbox" checked={allowSubs} onChange={(e) => setAllowSubs(e.target.checked)} />
              <span>Allow cheaper substitutes with the <b>same salt & strength</b></span>
            </label>
            <button className="btn btn-primary btn-block" disabled={!items.length || busy} onClick={findStores}>
              {busy ? 'Finding…' : 'Find pharmacies near me'}
            </button>
          </aside>
        </div>
      )}

      {step === 'stores' && (
        <div>
          <div className="section-head">
            <h2>{quotes.length} pharmacies can fill this prescription</h2>
            <button className="btn btn-ghost btn-sm" onClick={() => setStep('review')}>← Edit medicines</button>
          </div>
          {quotes.length === 0 && <Empty icon="store" title="No nearby pharmacy has these medicines">Try allowing substitutes or changing your location.</Empty>}
          <div className="quote-list">
            {quotes.map((q) => {
              const full = q.available_count === q.requested_count;
              const open = openQuote === q.store.id;
              return (
                <div key={q.store.id} className={`card quote ${full ? '' : 'partial'}`}>
                  <div className="quote-head" onClick={() => setOpenQuote(open ? null : q.store.id)}>
                    <div className="grow">
                      <div className="quote-title">
                        <b>{q.store.name}</b>
                        {q.badges.filter((b) => b !== 'All items available').map((b) => <span key={b} className={`badge badge-${b.toLowerCase()}`}>{b}</span>)}
                      </div>
                      <div className="muted small">{q.store.area} · {q.store.distance_km} km · <Icon name="clock" size={12} /> {q.store.eta_mins} min · ★ {q.store.rating}</div>
                      <div className={`avail small ${full ? 'ok' : 'partial'}`}>
                        {full ? `✓ All ${q.requested_count} medicines available` : `${q.available_count} of ${q.requested_count} available — missing ${q.missing.map((m) => m.name).join(', ')}`}
                      </div>
                    </div>
                    <div className="quote-total">
                      <div className="big">{inr(q.total)}</div>
                      <div className="muted small">{q.delivery_fee ? `incl. ${inr(q.delivery_fee)} delivery` : 'Free delivery'}</div>
                      {q.savings > 0 && <div className="off small">You save {inr(q.savings)}</div>}
                    </div>
                  </div>
                  {open && (
                    <div className="quote-body">
                      {q.lines.map((l) => (
                        <div key={l.medicine_id} className="quote-line small">
                          <span className="grow">{l.name} × {l.qty} {l.substituted && <span className="badge badge-generic">substitute</span>}</span>
                          <span>{inr(l.price * l.qty)}</span>
                        </div>
                      ))}
                      <button className="btn btn-primary" onClick={() => orderFrom(q)}>
                        Order from {q.store.name} <Icon name="chevron" size={14} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
