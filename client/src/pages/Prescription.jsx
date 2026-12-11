// Upload prescription -> AI reads it -> review medicines -> compare pharmacies for the whole list.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, fetchFileUrl, qs } from '../api.js';
import { Empty, GenericBadge, Icon, MedIcon, QtyStepper, RxBadge, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { inr, makeSamplePrescription, prepareUpload, storeRating } from '../utils.js';

function MedicinePicker({ onPick }) {
  const { location } = useApp();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      api(`/medicines/search?${qs({ q, lat: location?.lat, lng: location?.lng })}`).then((d) => setResults(d.results.slice(0, 6))).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [q, location]);
  return (
    <div className="picker">
      <div className="input-icon">
        <Icon name="plus" size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a medicine that's missing…" />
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

const READING_STEPS_AI = ['Uploading prescription…', 'Reading the handwriting…', 'Matching medicines to the catalog…'];
const READING_STEPS_OCR = ['Uploading prescription…', 'Scanning printed text…', 'Matching medicines to the catalog…'];

function ReadingProgress({ ai }) {
  const steps = ai ? READING_STEPS_AI : READING_STEPS_OCR;
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(steps.length - 1, x + 1)), ai ? 6000 : 4000);
    return () => clearInterval(t);
  }, [ai, steps.length]);
  return (
    <div className="reading-steps">
      {steps.map((s, idx) => (
        <div key={s} className={`rstep ${idx < i ? 'done' : ''} ${idx === i ? 'current' : ''}`}>
          <span>{idx < i ? '✓' : idx === i ? <span className="spinner spinner-sm" /> : ''}</span>
          {s}
        </div>
      ))}
    </div>
  );
}

export default function Prescription() {
  const { location, addItems, meta, showToast } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const fileInput = useRef(null);
  const cameraInput = useRef(null);
  const [step, setStep] = useState('upload');
  const [preview, setPreview] = useState(null); // { url, pdf, name }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [rx, setRx] = useState(null);
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const [allowSubs, setAllowSubs] = useState(false);
  const [quotes, setQuotes] = useState(null);
  const [openQuote, setOpenQuote] = useState(null);
  const ai = !!meta?.aiReading;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  const toItems = (parsed) =>
    parsed.items.map((it) => ({ medicine: it.medicine, qty: it.qty, dosage: it.dosage, line: it.line, confidence: it.confidence, substitutes: it.substitutes || [] }));

  // Refill: /prescription?id=12 reopens a saved prescription
  const refillId = params.get('id');
  useEffect(() => {
    if (!refillId) return;
    setStep('reading');
    api(`/prescriptions/${refillId}`)
      .then(async (d) => {
        setRx(d);
        setText(d.text || '');
        setItems(toItems(d));
        setStep('review');
        const url = await fetchFileUrl(`/prescriptions/${d.id}/file`).catch(() => null);
        if (url) setPreview({ url, pdf: d.mime_type === 'application/pdf', name: `Prescription #${d.id}` });
      })
      .catch((e) => {
        setError(e.message);
        setStep('upload');
      });
  }, [refillId]);

  async function upload(raw) {
    if (!raw) return;
    setError(null);
    let file;
    try {
      file = await prepareUpload(raw);
    } catch (e) {
      setError(e.message);
      return;
    }
    const pdf = file.type === 'application/pdf';
    setPreview({ url: pdf ? null : URL.createObjectURL(file), pdf, name: raw.name });
    setBusy(true);
    setStep('reading');
    try {
      const form = new FormData();
      form.append('file', file);
      const d = await api('/prescriptions', { method: 'POST', form });
      setRx(d);
      setText(d.text || '');
      setItems(toItems(d));
      setShowText(!d.items.length && !!d.text);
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
    try {
      const d = await api('/prescriptions/parse', { method: 'POST', body: { text } });
      setItems(toItems(d));
      setRx((r) => ({ ...r, unmatched: d.unmatched }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function findStores() {
    setBusy(true);
    setError(null);
    try {
      const list = items.map((i) => ({ medicine_id: i.medicine.id, qty: i.qty }));
      // remember the reviewed list so this prescription can be refilled later
      api(`/prescriptions/${rx.id}/items`, {
        method: 'PUT',
        body: { items: items.map((i) => ({ medicine_id: i.medicine.id, qty: i.qty, line: i.line, confidence: i.confidence, dosage: i.dosage })) },
      }).catch(() => {});
      const d = await api('/prescriptions/quote', { method: 'POST', body: { items: list, lat: location.lat, lng: location.lng, allow_substitutes: allowSubs } });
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
      q.lines.map((l) => ({ medicine_id: l.medicine_id, name: l.name, form: l.form, pack_size: l.pack_size, mrp: l.mrp, price: l.price, qty: l.qty, rx_required: l.rx_required })),
      { prescriptionId: rx.id, replace: true }
    );
    if (q.missing.length) showToast(`${q.missing.length} item(s) not available at ${q.store.name} were left out`);
    nav('/cart');
  }

  const update = (idx, patch) => setItems((list) => list.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  const remove = (idx) => setItems((list) => list.filter((_, i) => i !== idx));
  const needsCheck = items.filter((i) => i.confidence != null && i.confidence < 0.9).length;

  return (
    <div className="container page narrow">
      <h1 className="page-title">Order with prescription</h1>
      <div className="steps">
        {['Upload', 'Review medicines', 'Choose pharmacy'].map((s, i) => {
          const cur = { upload: 0, reading: 0, review: 1, stores: 2 }[step];
          return <div key={s} className={`step ${i === cur ? 'current' : ''} ${i < cur ? 'done' : ''}`}><span>{i < cur ? '✓' : i + 1}</span><b>{s}</b></div>;
        })}
      </div>
      {error && <div className="note error"><Icon name="alert" size={16} /> {error}</div>}

      {(step === 'upload' || step === 'reading') && (
        <div className="card pad">
          {step === 'reading' ? (
            <div className="reading">
              {preview?.url && <img src={preview.url} alt="Prescription" className="rx-preview scanning" />}
              {preview?.pdf && <div className="pdf-tile"><Icon name="file" size={40} /> {preview.name}</div>}
              <ReadingProgress ai={ai} />
            </div>
          ) : (
            <>
              <div className={`ai-banner ${ai ? 'on' : ''}`}>
                <Icon name="sparkle" size={20} />
                {ai ? (
                  <span><b>AI prescription reading is on.</b> Handwritten and printed prescriptions, photos or PDFs.</span>
                ) : (
                  <span><b>Basic scanning mode.</b> Printed prescriptions only. Add an AI key on the server to read handwriting (see README).</span>
                )}
              </div>
              <div
                className="dropzone"
                onClick={() => fileInput.current.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files[0]); }}
              >
                <Icon name="upload" size={36} />
                <h3>Upload your prescription</h3>
                <p className="muted">Drag & drop or click · JPG, PNG{ai ? ', PDF' : ''} up to 10 MB</p>
              </div>
              <div className="upload-actions">
                <button className="btn btn-primary" onClick={() => cameraInput.current.click()}><Icon name="camera" size={16} /> Take a photo</button>
                <button className="btn btn-ghost" onClick={() => fileInput.current.click()}><Icon name="image" size={16} /> Choose from gallery</button>
                <button className="btn btn-ghost" onClick={async () => upload(await makeSamplePrescription())}>Try a sample</button>
              </div>
              <input ref={fileInput} type="file" accept={ai ? 'image/*,application/pdf' : 'image/*'} hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
              <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
              <ul className="rx-tips muted small">
                <li><Icon name="check" size={14} /> Lay the prescription flat in good light, with the whole page in frame.</li>
                <li><Icon name="shield" size={14} /> Only the pharmacy you order from can see your prescription.</li>
                <li><Icon name="file" size={14} /> A pharmacist verifies every prescription medicine before it is sent.</li>
              </ul>
            </>
          )}
        </div>
      )}

      {step === 'review' && rx && (
        <div className="rx-review">
          <div className="card pad">
            <div className="section-head">
              <div>
                <h2>{items.length ? `We found ${items.length} ${items.length === 1 ? 'medicine' : 'medicines'}` : 'Add your medicines'}</h2>
                <span className={`badge ${rx.engine === 'ai' ? 'badge-ai' : 'badge-generic'}`}>
                  {rx.engine === 'ai' ? '✦ Read by AI' : 'Scanned text'}
                </span>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => { setStep('upload'); setItems([]); setRx(null); nav('/prescription', { replace: true }); }}>
                Upload another
              </button>
            </div>
            {(rx.doctor_name || rx.patient_name || rx.date) && (
              <div className="rx-meta">
                {rx.doctor_name && <div><span>Doctor</span><b>{rx.doctor_name}</b></div>}
                {rx.patient_name && <div><span>Patient</span><b>{rx.patient_name}</b></div>}
                {rx.date && <div><span>Date</span><b>{rx.date}</b></div>}
              </div>
            )}
            {rx.notPrescription && <div className="note warn"><Icon name="alert" size={16} /> This doesn't look like a prescription. Please check the photo.</div>}
            {rx.readError && <div className="note warn">{rx.readError}</div>}
            {rx.notes && <div className="note warn small"><Icon name="alert" size={16} /> {rx.notes}</div>}
            {needsCheck > 0 && (
              <div className="note warn small">
                <Icon name="alert" size={16} /> {needsCheck} {needsCheck === 1 ? 'item was' : 'items were'} hard to read. Please compare with your prescription.
              </div>
            )}
            {items.length === 0 && !rx.readError && <Empty title="No medicines detected">Add them with the search box below.</Empty>}
            <div className="list">
              {items.map((it, idx) => (
                <div key={it.medicine.id} className={`rx-item ${it.confidence != null && it.confidence < 0.9 ? 'unsure' : ''}`}>
                  <MedIcon form={it.medicine.form} size={44} />
                  <div className="grow">
                    <div className="med-name">
                      {it.medicine.name} {!!it.medicine.rx_required && <RxBadge />} {!!it.medicine.is_generic && <GenericBadge />}
                      {it.confidence != null && it.confidence < 0.9 && <span className="badge badge-warn">please check</span>}
                    </div>
                    <div className="muted small">{it.medicine.generic_name} · {it.medicine.pack_size}</div>
                    {it.line && <div className="read-as small">Written as: “{it.line}”</div>}
                    {it.dosage?.text && <div className="small dosage">Dosage: {it.dosage.text}</div>}
                    {it.substitutes?.length > 0 && (
                      <div className="sub-hint small">
                        <Icon name="swap" size={13} /> Same composition, cheaper: <b>{it.substitutes[0].name}</b> (MRP {inr(it.substitutes[0].mrp)} vs {inr(it.medicine.mrp)})
                        <button className="link-btn" onClick={() => update(idx, { medicine: it.substitutes[0], substitutes: [], confidence: null })}>Swap</button>
                      </div>
                    )}
                  </div>
                  <QtyStepper qty={it.qty} onChange={(q) => (q <= 0 ? remove(idx) : update(idx, { qty: q }))} />
                  <button className="icon-btn" onClick={() => remove(idx)} aria-label="Remove"><Icon name="trash" size={16} /></button>
                </div>
              ))}
            </div>
            {rx.unmatched?.length > 0 && (
              <div className="note warn small">
                Not in our catalog yet: {rx.unmatched.map((u) => `“${u}”`).join(', ')}. Search for an alternative below or ask the pharmacy.
              </div>
            )}
            <MedicinePicker
              onPick={(m) => !items.some((i) => i.medicine.id === m.id) && setItems((l) => [...l, { medicine: m, qty: 1, substitutes: [] }])}
            />
            {(text || rx.engine !== 'ai') && (
              <>
                <button className="link-btn small mt-s" onClick={() => setShowText((s) => !s)}>{showText ? 'Hide' : 'Show / edit'} detected text</button>
                {showText && (
                  <div className="scan-text">
                    <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="One medicine per line, e.g. Tab Dolo 650 1-0-1 x 5 days" />
                    <button className="btn btn-ghost btn-sm" onClick={reparse} disabled={busy}>Re-detect medicines from text</button>
                  </div>
                )}
              </>
            )}
          </div>
          <aside className="card pad rx-side">
            {preview?.url && <a href={preview.url} target="_blank" rel="noreferrer"><img src={preview.url} alt="Your prescription" className="rx-preview" /></a>}
            {preview?.pdf && <div className="pdf-tile"><Icon name="file" size={32} /> {preview.name}</div>}
            <label className="toggle">
              <input type="checkbox" checked={allowSubs} onChange={(e) => setAllowSubs(e.target.checked)} />
              <span>Allow cheaper substitutes with the <b>same salt & strength</b></span>
            </label>
            <button className="btn btn-primary btn-block" disabled={!items.length || busy} onClick={findStores}>
              {busy ? 'Finding pharmacies…' : 'Find pharmacies near me'}
            </button>
          </aside>
        </div>
      )}

      {step === 'stores' && (
        <div>
          <div className="section-head">
            <h2>{quotes.length} {quotes.length === 1 ? 'pharmacy has' : 'pharmacies have'} your medicines</h2>
            <button className="btn btn-ghost btn-sm" onClick={() => setStep('review')}>← Edit medicines</button>
          </div>
          {quotes.length === 0 && <Empty icon="store" title="No nearby pharmacy has these medicines">Try allowing substitutes or changing your location.</Empty>}
          <div className="quote-list">
            {quotes.map((q) => {
              const full = q.available_count === q.requested_count;
              const open = openQuote === q.store.id;
              return (
                <div key={q.store.id} className={`card quote ${full ? '' : 'partial'} ${open ? 'open' : ''}`}>
                  <div className="quote-head" onClick={() => setOpenQuote(open ? null : q.store.id)}>
                    <div className="grow">
                      <div className="quote-title">
                        <b>{q.store.name}</b>
                        {q.badges.filter((b) => b !== 'All items available').map((b) => <span key={b} className={`badge badge-${b.toLowerCase()}`}>{b}</span>)}
                      </div>
                      <div className="muted small">{q.store.area} · {q.store.distance_km} km · <Icon name="clock" size={12} /> {q.store.eta_mins} min · {storeRating(q.store)}</div>
                      <div className={`avail small ${full ? 'ok' : 'partial'}`}>
                        {full ? `✓ All ${q.requested_count} medicines available` : `${q.available_count} of ${q.requested_count} available · missing ${q.missing.map((m) => m.name).join(', ')}`}
                      </div>
                    </div>
                    <div className="quote-total">
                      <div className="big">{inr(q.total)}</div>
                      <div className="muted small">{q.delivery_fee ? `incl. ${inr(q.delivery_fee)} delivery` : 'Free delivery'}</div>
                      {q.savings > 0 && <div className="off small">Save {inr(q.savings)}</div>}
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
      {busy && step === 'review' && <Spinner />}
    </div>
  );
}
