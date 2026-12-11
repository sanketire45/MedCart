// Pharmacy partner dashboard: live orders, inventory & prices, store details.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fetchFileUrl, qs } from '../api.js';
import { Empty, Icon, Modal, RxBadge, SkeletonList, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { fmtDate, inr, parseDate, prepareUpload, STATUS_LABEL } from '../utils.js';

const NEXT_ACTIONS = {
  placed: [['accepted', 'Accept'], ['rejected', 'Reject']],
  accepted: [['packed', 'Mark packed'], ['rejected', 'Reject']],
  packed: [['out_for_delivery', 'Send for delivery']],
  out_for_delivery: [['delivered', 'Mark delivered']],
};
const ACTIVE = ['placed', 'accepted', 'packed', 'out_for_delivery'];
const REJECT_REASONS = ['Medicine out of stock', 'Prescription is not valid or unclear', 'Store closing / no delivery staff', 'Address outside delivery area'];

/** Short two-tone chime for new orders (no audio file needed). */
function chime() {
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.3);
    });
  } catch {
    /* audio not allowed until the user interacts with the page */
  }
}

function OrdersPanel({ storeId, onChange }) {
  const [orders, setOrders] = useState(null);
  const [tab, setTab] = useState('active');
  const [rxUrl, setRxUrl] = useState(null);
  const [error, setError] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const seen = useRef(null);

  const load = useCallback(
    () =>
      api(`/owner/orders?${qs({ store_id: storeId })}`).then((d) => {
        const newIds = d.orders.filter((o) => o.status === 'placed').map((o) => o.id);
        // alert when an order arrives that we haven't seen yet
        if (seen.current && newIds.some((id) => !seen.current.has(id))) chime();
        seen.current = new Set(newIds);
        document.title = newIds.length ? `(${newIds.length}) New order · MedCart Partner` : 'MedCart Partner';
        setOrders(d.orders);
      }),
    [storeId]
  );
  useEffect(() => () => { document.title = 'MedCart — Medicines from nearby pharmacies'; }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000); // new orders show up automatically
    return () => clearInterval(t);
  }, [load]);

  async function move(order, status, note) {
    setError(null);
    try {
      await api(`/owner/orders/${order.id}`, { method: 'PATCH', body: { status, note } });
      await load();
      onChange?.();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!orders) return <SkeletonList rows={3} />;
  const shown = orders.filter((o) => (tab === 'active' ? ACTIVE.includes(o.status) : !ACTIVE.includes(o.status)));
  const today = new Date().toDateString();
  const todays = orders.filter((o) => parseDate(o.created_at).toDateString() === today);

  return (
    <>
      <div className="stats">
        <div className="stat"><span>Active orders</span><b>{orders.filter((o) => ACTIVE.includes(o.status)).length}</b></div>
        <div className="stat"><span>Orders today</span><b>{todays.length}</b></div>
        <div className="stat"><span>Delivered sales today</span><b>{inr(todays.filter((o) => o.status === 'delivered').reduce((s, o) => s + o.subtotal, 0))}</b></div>
      </div>
      <div className="seg seg-inline">
        <button className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>Active</button>
        <button className={tab === 'past' ? 'active' : ''} onClick={() => setTab('past')}>Completed</button>
      </div>
      {error && <div className="note error">{error}</div>}
      {shown.length === 0 ? (
        <Empty icon="file" title={tab === 'active' ? 'No active orders' : 'No completed orders yet'}>
          {tab === 'active' && 'New orders appear here automatically.'}
        </Empty>
      ) : (
        <div className="order-list">
          {shown.map((o) => (
            <div key={o.id} className={`card pad porder ${o.status === 'placed' ? 'new' : ''}`}>
              <div className="section-head">
                <div>
                  <b>Order #{o.id}</b> <span className={`status status-${o.status}`}>{STATUS_LABEL[o.status]}</span>
                  <div className="muted small">{fmtDate(o.created_at)} · {o.customer_name} · {o.delivery_phone} · {o.distance_km} km</div>
                </div>
                <div className="big">{inr(o.total)}</div>
              </div>
              <div className="small">{o.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</div>
              <div className="muted small">{o.delivery_address} · {o.payment_method === 'cod' ? 'Cash' : 'UPI'} on delivery</div>
              {o.status_note && <div className="small muted">Note: {o.status_note}</div>}
              {o.rating && <div className="small">Customer rating: {'★'.repeat(o.rating)}{o.review ? ` · “${o.review}”` : ''}</div>}
              <div className="row-gap mt-s">
                {o.prescription_id && (
                  <button className="btn btn-ghost btn-sm" onClick={() => fetchFileUrl(`/prescriptions/${o.prescription_id}/file`).then(setRxUrl).catch((e) => setError(e.message))}>
                    <RxBadge /> View prescription
                  </button>
                )}
                {(NEXT_ACTIONS[o.status] || []).map(([s, label]) => (
                  <button
                    key={s}
                    className={`btn btn-sm ${s === 'rejected' ? 'btn-danger' : 'btn-primary'}`}
                    onClick={() => (s === 'rejected' ? setRejecting(o) : move(o, s))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {rejecting && (
        <Modal
          title={`Reject order #${rejecting.id}?`}
          onClose={() => setRejecting(null)}
          actions={
            <>
              <button className="btn btn-ghost" onClick={() => setRejecting(null)}>Back</button>
              <button className="btn btn-danger-solid" disabled={!reason.trim()} onClick={() => { move(rejecting, 'rejected', reason); setRejecting(null); }}>
                Reject order
              </button>
            </>
          }
        >
          <p className="small muted">The customer will see this reason. Stock is returned to your inventory.</p>
          <div className="reason-list">
            {REJECT_REASONS.map((r) => (
              <label key={r} className={`radio ${reason === r ? 'active' : ''}`}>
                <input type="radio" checked={reason === r} onChange={() => setReason(r)} /> {r}
              </label>
            ))}
          </div>
          <input className="mt-s" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" />
        </Modal>
      )}
      {rxUrl && (
        <Modal title="Prescription" onClose={() => setRxUrl(null)}>
          <img src={rxUrl} alt="Prescription" className="rx-full" />
        </Modal>
      )}
    </>
  );
}

/** onSubmit(fields) replaces the API call (used during sign-up, before the user is a partner). */
export function NewMedicineForm({ categories, onCreated, onSubmit }) {
  const [f, setF] = useState({ name: '', brand: '', generic_name: '', manufacturer: '', category: categories[0], form: 'tablet', pack_size: '', pack_units: '', mrp: '', rx_required: false });
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  async function submit(e) {
    e.preventDefault();
    try {
      if (onSubmit) return onCreated(await onSubmit(f));
      const d = await api('/owner/medicines', { method: 'POST', body: f });
      onCreated(d.medicine);
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="grid-form" onSubmit={submit}>
      <label className="field"><span>Product name *</span><input value={f.name} onChange={set('name')} placeholder="e.g. Augmentin 375 Tablet" /></label>
      <label className="field"><span>Brand</span><input value={f.brand} onChange={set('brand')} /></label>
      <label className="field"><span>Composition (salt + strength) *</span><input value={f.generic_name} onChange={set('generic_name')} placeholder="e.g. Amoxicillin 250mg + Clavulanic Acid 125mg" /></label>
      <label className="field"><span>Manufacturer</span><input value={f.manufacturer} onChange={set('manufacturer')} /></label>
      <label className="field"><span>Category</span><select value={f.category} onChange={set('category')}>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="field"><span>Form</span><select value={f.form} onChange={set('form')}>{['tablet', 'capsule', 'syrup', 'gel', 'cream', 'ointment', 'drops', 'injection', 'device', 'other'].map((x) => <option key={x}>{x}</option>)}</select></label>
      <label className="field"><span>Pack size</span><input value={f.pack_size} onChange={set('pack_size')} placeholder="Strip of 10 tablets" /></label>
      <label className="field"><span>Units per pack</span><input value={f.pack_units} onChange={set('pack_units')} inputMode="numeric" /></label>
      <label className="field"><span>MRP (₹) *</span><input value={f.mrp} onChange={set('mrp')} inputMode="decimal" /></label>
      <label className="toggle"><input type="checkbox" checked={f.rx_required} onChange={set('rx_required')} /> Prescription required</label>
      {error && <div className="note error span2">{error}</div>}
      <button className="btn btn-primary span2">Add to catalog</button>
    </form>
  );
}

function InventoryPanel({ storeId }) {
  const { meta, showToast, confirm } = useApp();
  const [lowOnly, setLowOnly] = useState(false);
  const [items, setItems] = useState(null);
  const [edits, setEdits] = useState({});
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [adding, setAdding] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(() => api(`/owner/stores/${storeId}/inventory`).then((d) => { setItems(d.items); setEdits({}); }), [storeId]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => api(`/medicines/search?${qs({ q })}`).then((d) => setResults(d.results.slice(0, 8))), 250);
    return () => clearTimeout(t);
  }, [q]);

  async function save(medicine_id, price, stock) {
    setError(null);
    try {
      await api(`/owner/stores/${storeId}/inventory`, { method: 'PUT', body: { medicine_id, price, stock } });
      showToast('Saved');
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function removeItem(m) {
    const ok = await confirm({ title: `Remove ${m.name}?`, message: 'Customers will no longer see this product in your store.', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    await api(`/owner/stores/${storeId}/inventory/${m.id}`, { method: 'DELETE' });
    load();
  }

  if (!items) return <SkeletonList rows={5} />;
  const listed = new Set(items.map((i) => i.id));
  const lowCount = items.filter((i) => i.stock <= 5).length;
  const shown = items.filter(
    (i) => (!lowOnly || i.stock <= 5) && (!filter || `${i.name} ${i.generic_name}`.toLowerCase().includes(filter.toLowerCase()))
  );

  return (
    <>
      <div className="card pad">
        <h3>Add a product to your store</h3>
        <div className="picker">
          <div className="input-icon">
            <Icon name="search" size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the medicine catalog…" />
          </div>
          {results.length > 0 && (
            <div className="picker-menu">
              {results.map((m) => (
                <button key={m.id} disabled={listed.has(m.id)} onClick={() => { setAdding({ med: m, price: m.mrp, stock: 10 }); setQ(''); }}>
                  <b>{m.name}</b> <span className="muted small">{m.generic_name} · MRP {inr(m.mrp)}</span>
                  {listed.has(m.id) && <span className="muted small"> · already listed</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        {adding && (
          <div className="add-line">
            <b className="grow">{adding.med.name} <span className="muted small">MRP {inr(adding.med.mrp)}</span></b>
            <label>Price ₹<input className="num" value={adding.price} onChange={(e) => setAdding({ ...adding, price: e.target.value })} /></label>
            <label>Stock<input className="num" value={adding.stock} onChange={(e) => setAdding({ ...adding, stock: e.target.value })} /></label>
            <button className="btn btn-primary btn-sm" onClick={async () => (await save(adding.med.id, adding.price, adding.stock)) && setAdding(null)}>Add</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setAdding(null)}>Cancel</button>
          </div>
        )}
        <button className="link-btn small mt-s" onClick={() => setShowNew((s) => !s)}>Product not in catalog? Create it</button>
        {showNew && meta && (
          <NewMedicineForm
            categories={meta.categories}
            onCreated={(m) => { setShowNew(false); setAdding({ med: m, price: m.mrp, stock: 10 }); }}
          />
        )}
      </div>

      {error && <div className="note error">{error}</div>}
      <div className="card">
        <div className="table-tools">
          <b>{items.length} products listed</b>
          <div className="row-gap">
            {lowCount > 0 && (
              <label className="toggle-chip warn"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock ({lowCount})</label>
            )}
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter…" />
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Medicine</th><th>MRP</th><th>Your price</th><th>Stock</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((m) => {
                const e = edits[m.id] || {};
                const price = e.price ?? m.price;
                const stock = e.stock ?? m.stock;
                const dirty = e.price !== undefined || e.stock !== undefined;
                return (
                  <tr key={m.id} className={m.stock === 0 ? 'oos-row' : m.stock <= 5 ? 'low-row' : ''}>
                    <td>
                      <div className="med-name">{m.name} {!!m.rx_required && <RxBadge />}</div>
                      <div className="muted small">{m.generic_name}</div>
                    </td>
                    <td>{inr(m.mrp)}</td>
                    <td><input className="num" value={price} onChange={(ev) => setEdits({ ...edits, [m.id]: { ...e, price: ev.target.value } })} /></td>
                    <td><input className="num" value={stock} onChange={(ev) => setEdits({ ...edits, [m.id]: { ...e, stock: ev.target.value } })} /></td>
                    <td className="nowrap">
                      {dirty && <button className="btn btn-primary btn-sm" onClick={() => save(m.id, price, stock)}>Save</button>}
                      <button className="icon-btn" onClick={() => removeItem(m)} aria-label="Remove"><Icon name="trash" size={16} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

const CSV_TEMPLATE = 'Item Name,Qty,Free,MRP\nDolo 650 Tablet,20,2,34\nPan 40 Tablet,10,0,155\nAzithral 500 Tablet,5,0,119\n';
const discountedPrice = (mrp, pct) => Math.min(mrp, Math.max(0.5, Math.round(mrp * (1 - (Number(pct) || 0) / 100) * 2) / 2));

function DiscountCard({ store, onChange }) {
  const { showToast, confirm } = useApp();
  const [d, setD] = useState(String(store.discount_pct ?? 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function apply(all) {
    if (all) {
      const ok = await confirm({
        title: `Set every price to ${d}% off MRP?`,
        message: `This replaces the prices of all ${store.item_count} products in ${store.name}, including ones you set by hand.`,
        confirmLabel: 'Re-price everything',
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api(`/owner/stores/${store.id}/discount`, { method: 'POST', body: { discount_pct: d, apply_to_all: all } });
      showToast(all ? `Updated ${r.updated} prices` : 'Default discount saved');
      onChange?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card pad">
      <h3><Icon name="rupee" size={18} /> Store-wide discount</h3>
      <p className="muted small">Used for new products and bill imports. Re-price everything to match it in one go.</p>
      <div className="discount-row">
        <input type="range" min="0" max="30" step="1" value={d} onChange={(e) => setD(e.target.value)} aria-label="Discount percent" />
        <b className="discount-val">{d}% off</b>
      </div>
      <div className="muted small">MRP ₹100 → {inr(discountedPrice(100, d))} · MRP ₹250 → {inr(discountedPrice(250, d))}</div>
      {error && <div className="note error">{error}</div>}
      <div className="row-gap mt-s">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => apply(true)}>Re-price all {store.item_count} products</button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply(false)}>Only use for new products</button>
      </div>
    </div>
  );
}

function ImportCard({ store, onChange }) {
  const { meta, showToast } = useApp();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [res, setRes] = useState(null);
  const [rows, setRows] = useState([]);
  const [mode, setMode] = useState('add');

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setRes(null);
    try {
      const isCsv = /\.csv$/i.test(file.name) || /csv|text\/plain/.test(file.type);
      const form = new FormData();
      form.append('file', isCsv ? file : await prepareUpload(file), file.name);
      const r = await api(`/owner/stores/${store.id}/import`, { method: 'POST', form });
      setRes(r);
      setRows(r.items.map((it) => ({ ...it, include: true })));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function applyRows() {
    const items = rows.filter((r) => r.include).map((r) => ({ medicine_id: r.medicine.id, qty: r.qty, price: r.price }));
    setBusy(true);
    setError(null);
    try {
      const r = await api(`/owner/stores/${store.id}/import/apply`, { method: 'POST', body: { mode, items } });
      showToast(`Stock updated: ${r.updated} changed, ${r.added} new`);
      setRes(null);
      setRows([]);
      onChange?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const engineLabel = { ai: 'Read by AI', ocr: 'Scanned text (check carefully)', csv: 'CSV file' };

  return (
    <div className="card pad">
      <h3><Icon name="camera" size={18} /> Update stock from a bill or file</h3>
      <p className="muted small">
        Upload a photo or PDF of a distributor bill, or a CSV exported from your billing software (Marg, Busy, Tally or Excel).
        {meta?.aiReading ? ' Bills are read by AI, so handwritten quantities work too.' : ' Printed bills work best. Add an AI key on the server to read handwritten bills.'}
      </p>
      <div className="row-gap">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={14} /> {busy && !res ? 'Reading…' : 'Upload bill or CSV'}
        </button>
        <a className="link-strong small" href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`} download="medcart-stock-template.csv">Download CSV template</a>
        <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf,.csv,text/csv" onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      {busy && !res && <Spinner label="Reading your bill…" />}
      {error && <div className="note error">{error}</div>}

      {res && (
        <div className="import-review">
          <div className="section-head mt-s">
            <div>
              <b>{rows.length} products found</b> <span className="badge badge-best">{engineLabel[res.engine]}</span>
              <div className="muted small">Check the quantities and prices, then apply.</div>
            </div>
            <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="How to apply quantities">
              <option value="add">Add to current stock (new purchase)</option>
              <option value="set">Replace stock (stock count)</option>
            </select>
          </div>
          {res.note && <div className="note warn">{res.note}</div>}
          {rows.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th /><th>Product</th><th>Now</th><th>Qty</th><th>Price</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.medicine.id} className={r.include ? '' : 'dim'}>
                      <td><input type="checkbox" checked={r.include} onChange={(e) => edit(i, { include: e.target.checked })} aria-label={`Include ${r.medicine.name}`} /></td>
                      <td>
                        <div className="med-name">{r.medicine.name} {r.confidence < 0.8 && <span className="badge badge-warn">Check</span>}</div>
                        <div className="muted small">Read as: {r.line} · MRP {inr(r.medicine.mrp)}</div>
                      </td>
                      <td className="muted">{r.current_stock ?? 'new'}</td>
                      <td><input className="num" value={r.qty} onChange={(e) => edit(i, { qty: e.target.value })} inputMode="numeric" /></td>
                      <td><input className="num" value={r.price} onChange={(e) => edit(i, { price: e.target.value })} inputMode="decimal" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {res.unmatched.length > 0 && (
            <div className="note warn">
              <Icon name="alert" size={16} />
              <span>Not in our catalog yet: {res.unmatched.join(', ')}. Add them under Inventory → “Product not in catalog?”.</span>
            </div>
          )}
          <div className="row-gap mt-s">
            <button className="btn btn-primary" disabled={busy || !rows.some((r) => r.include)} onClick={applyRows}>
              Apply to {rows.filter((r) => r.include).length} products
            </button>
            <button className="btn btn-ghost" onClick={() => { setRes(null); setRows([]); }}>Discard</button>
          </div>
        </div>
      )}
    </div>
  );
}

function StoreForm({ store, onSaved }) {
  const { meta } = useApp();
  const [f, setF] = useState(
    store || { name: '', address: '', area: '', city: 'Pune', pincode: '', phone: '', license_no: '', lat: '', lng: '', open_time: '08:00', close_time: '22:00', prep_mins: 10, is_open: 1 }
  );
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value });

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const d = await api(store ? `/owner/stores/${store.id}` : '/owner/stores', { method: store ? 'PUT' : 'POST', body: { ...f, is_open: !!Number(f.is_open) } });
      onSaved(d.store);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card pad grid-form" onSubmit={submit}>
      <h3 className="span2">Store details</h3>
      <label className="field span2"><span>Pharmacy name *</span><input value={f.name} onChange={set('name')} /></label>
      <label className="field span2"><span>Address *</span><input value={f.address} onChange={set('address')} placeholder="Shop no., street, landmark" /></label>
      <label className="field"><span>Area</span><input value={f.area} onChange={set('area')} /></label>
      <label className="field"><span>City</span><input value={f.city} onChange={set('city')} /></label>
      <label className="field"><span>Pincode</span><input value={f.pincode} onChange={set('pincode')} /></label>
      <label className="field"><span>Phone</span><input value={f.phone} onChange={set('phone')} /></label>
      <label className="field"><span>Drug licence no.</span><input value={f.license_no} onChange={set('license_no')} /></label>
      <label className="field"><span>Packing time (min)</span><input value={f.prep_mins} onChange={set('prep_mins')} inputMode="numeric" /></label>
      <label className="field"><span>Opens at</span><input type="time" value={f.open_time} onChange={set('open_time')} /></label>
      <label className="field"><span>Closes at</span><input type="time" value={f.close_time} onChange={set('close_time')} /></label>
      <label className="field"><span>Latitude *</span><input value={f.lat} onChange={set('lat')} /></label>
      <label className="field"><span>Longitude *</span><input value={f.lng} onChange={set('lng')} /></label>
      <div className="span2 row-gap">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.geolocation?.getCurrentPosition((p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })))}>
          <Icon name="locate" size={14} /> Use my current location
        </button>
        <select onChange={(e) => { const a = meta?.areas[e.target.value]; if (a) setF((x) => ({ ...x, lat: a.lat, lng: a.lng, area: x.area || a.label.split(',')[0] })); }} defaultValue="">
          <option value="" disabled>…or pick an area</option>
          {meta?.areas.map((a, i) => <option key={a.label} value={i}>{a.label}</option>)}
        </select>
      </div>
      <label className="toggle span2"><input type="checkbox" checked={!!Number(f.is_open)} onChange={set('is_open')} /> Accepting orders now</label>
      {error && <div className="note error span2">{error}</div>}
      <button className="btn btn-primary span2" disabled={saving}>{saving ? 'Saving…' : store ? 'Save changes' : 'Create pharmacy'}</button>
    </form>
  );
}

export default function Partner() {
  const { user } = useApp();
  const [stores, setStores] = useState(null);
  const [storeId, setStoreId] = useState(null);
  const [tab, setTab] = useState('orders');

  const loadStores = useCallback(
    () =>
      api('/owner/stores').then((d) => {
        setStores(d.stores);
        // open the store that has live orders first
        setStoreId((cur) => cur ?? d.stores.find((s) => s.active_orders)?.id ?? d.stores[0]?.id ?? null);
      }),
    []
  );
  useEffect(() => {
    if (user.role === 'store_owner') loadStores();
  }, [user.role, loadStores]);

  if (user.role !== 'store_owner') {
    return (
      <div className="container page narrow">
        <div className="card pad center partner-cta">
          <Icon name="store" size={40} />
          <h1>List your pharmacy on medcart</h1>
          <p className="muted">Reach customers in your neighbourhood, get orders on your phone, and set your own prices.</p>
          <Link to="/register-store?start=1" className="btn btn-primary">Register your pharmacy</Link>
        </div>
      </div>
    );
  }
  if (!stores) return <Spinner />;
  const store = stores.find((s) => s.id === storeId);
  if (!stores.length) {
    return (
      <div className="container page narrow">
        <div className="card pad center partner-cta">
          <Icon name="store" size={40} />
          <h1>Add your first pharmacy</h1>
          <p className="muted">Find your store on the map, confirm your licence and pick what you stock.</p>
          <Link to="/register-store?start=1" className="btn btn-primary">Register your pharmacy</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container page">
      <div className="partner-head">
        <h1 className="page-title">Partner dashboard</h1>
        {stores.length > 0 && (
          <select value={storeId ?? ''} onChange={(e) => setStoreId(Number(e.target.value))}>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>{s.name} — {s.area}{s.active_orders ? ` (${s.active_orders} active)` : ''}</option>
            ))}
          </select>
        )}
      </div>
      <div className="tabs">
        {store && [['orders', 'Orders'], ['inventory', 'Inventory & prices'], ['bulk', 'Bulk update'], ['settings', 'Store details']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
        <Link to="/register-store?start=1" className="tab-link">+ Add pharmacy</Link>
      </div>
      {store && !store.is_open && <div className="note warn">{store.name} is marked closed — customers can't order. Change this in Store details.</div>}
      {store && !store.verified && (
        <div className="note warn"><Icon name="shield" size={16} /> Licence {store.license_no || ''} is pending verification. Your store is live; the “Licence verified” badge appears once it’s checked.</div>
      )}

      {tab === 'orders' && store && <OrdersPanel key={store.id} storeId={store.id} onChange={loadStores} />}
      {tab === 'inventory' && store && <InventoryPanel key={store.id} storeId={store.id} />}
      {tab === 'bulk' && store && (
        <div className="bulk-grid" key={store.id}>
          <DiscountCard store={store} onChange={loadStores} />
          <ImportCard store={store} onChange={loadStores} />
        </div>
      )}
      {tab === 'settings' && store && <StoreForm key={store.id} store={store} onSaved={() => loadStores()} />}
    </div>
  );
}
