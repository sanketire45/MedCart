import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Icon, MedIcon, QtyStepper, RxBadge, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { fmtDate, inr, prepareUpload } from '../utils.js';

export default function Cart() {
  const { cart, setQty, user, location, meta, clearCart, setCartPrescription, syncCartPrices, confirm } = useApp();
  const [priceNote, setPriceNote] = useState(false);
  const nav = useNavigate();
  const [bill, setBill] = useState(null);
  const [billError, setBillError] = useState(null);
  const [address, setAddress] = useState(user?.address || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [payment, setPayment] = useState('cod');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState(null);
  const [rxList, setRxList] = useState([]);
  const [rxUploading, setRxUploading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    setAddress((a) => a || user?.address || '');
    setPhone((p) => p || user?.phone || '');
    if (user) api('/prescriptions').then((d) => setRxList(d.prescriptions)).catch(() => {});
  }, [user]);

  // live bill from the server (real prices, stock, delivery fee)
  const key = JSON.stringify([cart.store?.id, cart.items.map((i) => [i.medicine_id, i.qty]), location?.lat, location?.lng]);
  useEffect(() => {
    if (!cart.store || !cart.items.length || !location) return setBill(null);
    setBillError(null);
    api('/orders/preview', {
      method: 'POST',
      body: { store_id: cart.store.id, items: cart.items.map((i) => ({ medicine_id: i.medicine_id, qty: i.qty })), lat: location.lat, lng: location.lng },
    })
      .then((b) => {
        setBill(b);
        if (b.lines.some((l) => cart.items.find((i) => i.medicine_id === l.medicine_id)?.price !== l.price)) setPriceNote(true);
        syncCartPrices(b.lines);
      })
      .catch((e) => { setBill(null); setBillError(e.message); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!cart.items.length) {
    return (
      <div className="container page mid">
        <Empty icon="cart" title="Your cart is empty">
          <p>Search for a medicine or upload a prescription to get started.</p>
          <div className="row-gap center">
            <Link to="/search" className="btn btn-ghost">Browse medicines</Link>
            <Link to="/prescription" className="btn btn-primary">Upload prescription</Link>
          </div>
        </Empty>
      </div>
    );
  }

  const needsRx = cart.items.some((i) => i.rx_required);

  async function uploadRx(file) {
    if (!file) return;
    setRxUploading(true);
    try {
      const form = new FormData();
      form.append('file', await prepareUpload(file));
      const d = await api('/prescriptions', { method: 'POST', form });
      setCartPrescription(d.id);
      setRxList((l) => [{ id: d.id, original_name: file.name, created_at: new Date().toISOString() }, ...l]);
    } catch (e) {
      setError(e.message);
    } finally {
      setRxUploading(false);
    }
  }

  async function placeOrder() {
    if (!user) return nav('/login?next=/cart');
    setPlacing(true);
    setError(null);
    try {
      const d = await api('/orders', {
        method: 'POST',
        body: {
          store_id: cart.store.id,
          items: cart.items.map((i) => ({ medicine_id: i.medicine_id, qty: i.qty })),
          address, phone, payment_method: payment,
          prescription_id: cart.prescriptionId,
          lat: location.lat, lng: location.lng,
        },
      });
      clearCart();
      nav(`/orders/${d.id}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setPlacing(false);
    }
  }

  const freeAbove = meta?.freeDeliveryAbove ?? 299;

  return (
    <div className="container page mid">
      <h1 className="page-title">Checkout</h1>
      <div className="checkout">
        <div className="col">
          <div className="card pad">
            <div className="section-head">
              <div>
                <Link to={`/store/${cart.store.id}`} className="store-link big">{cart.store.name}</Link>
                <div className="muted small">{cart.store.area}{bill && <> · {bill.distance_km} km · delivery in ~{bill.eta_mins} min</>}</div>
              </div>
              <div className="row-gap">
                <Link to={`/store/${cart.store.id}`} className="link-strong small">+ Add more</Link>
                <button
                  className="link-btn small muted"
                  onClick={async () => (await confirm({ title: 'Empty cart?', message: 'All items will be removed from your cart.', confirmLabel: 'Empty cart', danger: true })) && clearCart()}
                >
                  Clear
                </button>
              </div>
            </div>
            {priceNote && <div className="note warn small"><Icon name="alert" size={16} /> Some prices changed since you added them. Your cart shows the latest prices.</div>}
            <div className="list">
              {cart.items.map((i) => (
                <div key={i.medicine_id} className="cart-item">
                  <MedIcon form={i.form} size={40} />
                  <div className="grow">
                    <div className="med-name">{i.name} {i.rx_required && <RxBadge />}</div>
                    <div className="muted small">{i.pack_size}</div>
                  </div>
                  <QtyStepper qty={i.qty} onChange={(q) => setQty(i.medicine_id, q)} />
                  <div className="cart-price">
                    {inr(i.price * i.qty)}
                    {i.mrp > i.price && <s className="muted small">{inr(i.mrp * i.qty)}</s>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {needsRx && (
            <div className={`card pad rx-box ${cart.prescriptionId ? 'ok' : 'need'}`}>
              <h3><Icon name="file" /> Prescription {cart.prescriptionId ? 'attached' : 'required'}</h3>
              {cart.prescriptionId ? (
                <p className="small">Prescription #{cart.prescriptionId} will be shared with {cart.store.name} for verification.</p>
              ) : (
                <p className="small muted">Some items need a valid doctor's prescription. The pharmacist verifies it before dispatch.</p>
              )}
              <div className="row-gap">
                {rxList.length > 0 && (
                  <select value={cart.prescriptionId || ''} onChange={(e) => setCartPrescription(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Choose an uploaded prescription</option>
                    {rxList.map((p) => (
                      <option key={p.id} value={p.id}>#{p.id} · {p.doctor_name || p.original_name || 'prescription'}{p.created_at ? ` · ${fmtDate(p.created_at)}` : ''}</option>
                    ))}
                  </select>
                )}
                <button className="btn btn-ghost btn-sm" onClick={() => (user ? fileRef.current.click() : nav('/login?next=/cart'))} disabled={rxUploading}>
                  {rxUploading ? 'Uploading…' : 'Upload new'}
                </button>
                <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => { uploadRx(e.target.files[0]); e.target.value = ''; }} />
              </div>
            </div>
          )}

          <div className="card pad">
            <h3>Delivery details</h3>
            <label className="field">
              <span>Address</span>
              <textarea rows={3} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="House / flat no., building, street, landmark" />
            </label>
            <label className="field">
              <span>Phone</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile number" inputMode="numeric" />
            </label>
            <div className="field">
              <span>Payment</span>
              <div className="radio-row">
                <label className={`radio ${payment === 'cod' ? 'active' : ''}`}><input type="radio" checked={payment === 'cod'} onChange={() => setPayment('cod')} /> Cash on delivery</label>
                <label className={`radio ${payment === 'upi_on_delivery' ? 'active' : ''}`}><input type="radio" checked={payment === 'upi_on_delivery'} onChange={() => setPayment('upi_on_delivery')} /> UPI on delivery</label>
              </div>
            </div>
          </div>
        </div>

        <aside className="card pad bill">
          <h3>Bill details</h3>
          {billError && <div className="note error">{billError}</div>}
          {!bill && !billError && <Spinner />}
          {bill && (
            <>
              <div className="bill-row"><span>Item total (MRP)</span><span>{inr(bill.mrp_total)}</span></div>
              <div className="bill-row off"><span>Pharmacy discount</span><span>− {inr(bill.savings)}</span></div>
              <div className="bill-row">
                <span>Delivery fee · {bill.distance_km} km</span>
                <span>{bill.delivery_fee ? inr(bill.delivery_fee) : <span className="off">FREE</span>}</span>
              </div>
              {bill.delivery_fee > 0 && <div className="hint small">Add {inr(freeAbove - bill.subtotal)} more for free delivery</div>}
              <div className="bill-row total"><span>To pay</span><span>{inr(bill.total)}</span></div>
              {bill.savings > 0 && <div className="savings">🎉 You save {inr(bill.savings)} on this order</div>}
            </>
          )}
          {error && <div className="note error">{error}</div>}
          <button
            className="btn btn-primary btn-block"
            disabled={placing || !bill || (needsRx && !cart.prescriptionId && !!user)}
            onClick={placeOrder}
          >
            {!user ? 'Log in to place order' : placing ? 'Placing order…' : needsRx && !cart.prescriptionId ? 'Attach prescription to continue' : `Place order · ${bill ? inr(bill.total) : ''}`}
          </button>
        </aside>
      </div>
    </div>
  );
}
