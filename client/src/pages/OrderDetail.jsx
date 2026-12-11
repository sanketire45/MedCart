import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Icon, SkeletonList, Stars } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { fmtDate, fmtTime, inr, parseDate, STATUS_LABEL, STATUS_STEPS } from '../utils.js';
import { useReorder } from './Orders.jsx';

const DONE = ['delivered', 'rejected', 'cancelled'];

function RateOrder({ order, onRated }) {
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      const d = await api(`/orders/${order.id}/rate`, { method: 'POST', body: { rating, review } });
      onRated(d.order);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card pad rate-card" id="rate">
      <h3>How was your order from {order.store_name}?</h3>
      <Stars value={rating} onChange={setRating} size={30} />
      {rating > 0 && (
        <>
          <textarea rows={2} value={review} onChange={(e) => setReview(e.target.value)} placeholder="Tell others about delivery speed, packaging, service (optional)" />
          {error && <div className="note error">{error}</div>}
          <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'Submitting…' : 'Submit rating'}</button>
        </>
      )}
    </div>
  );
}

export default function OrderDetail() {
  const { id } = useParams();
  const { user, confirm, showToast } = useApp();
  const reorder = useReorder();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const { hash } = useLocation();

  useEffect(() => {
    if (order && hash === '#rate') document.getElementById('rate')?.scrollIntoView({ behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, hash]);

  useEffect(() => {
    let timer;
    const load = () =>
      api(`/orders/${id}`)
        .then((d) => {
          setOrder(d.order);
          // live tracking: poll until the order is finished
          if (!DONE.includes(d.order.status)) timer = setTimeout(load, 4000);
        })
        .catch((e) => setError(e.message));
    load();
    return () => clearTimeout(timer);
  }, [id]);

  if (error) return <div className="container page"><Empty title={error}><Link to="/orders" className="link-strong">Back to orders</Link></Empty></div>;
  if (!order) return <div className="container page narrow"><SkeletonList rows={3} /></div>;

  const at = Object.fromEntries(order.events.map((e) => [e.status, e.created_at]));
  const stopped = ['rejected', 'cancelled'].includes(order.status);
  const curIdx = STATUS_STEPS.indexOf(order.status);
  const eta = new Date(parseDate(order.created_at).getTime() + order.eta_mins * 60000);
  const isCustomer = order.user_id === user.id;

  async function cancel() {
    const ok = await confirm({
      title: 'Cancel this order?',
      message: `Your order from ${order.store_name} will be cancelled. You can't undo this.`,
      confirmLabel: 'Cancel order',
      cancelLabel: 'Keep order',
      danger: true,
    });
    if (!ok) return;
    try {
      const d = await api(`/orders/${order.id}/cancel`, { method: 'POST' });
      setOrder(d.order);
      showToast('Order cancelled');
    } catch (e) {
      showToast(e.message);
    }
  }

  return (
    <div className="container page narrow">
      <Link to="/orders" className="back-link">← All orders</Link>
      <div className={`track-head card pad ${stopped ? 'stopped' : ''}`}>
        <div>
          <div className="muted small">Order #{order.id} · {fmtDate(order.created_at)}</div>
          <h1>{STATUS_LABEL[order.status]}</h1>
          {!stopped && order.status !== 'delivered' && (
            <div className="muted">Arriving by <b>{eta.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b> · {order.distance_km} km away</div>
          )}
          {order.status === 'rejected' && (
            <div className="muted">
              {order.store_name} couldn't fulfil this order{order.status_note ? `: “${order.status_note}”` : '.'} You have not been charged.
            </div>
          )}
          {order.status === 'cancelled' && <div className="muted">This order was cancelled. You have not been charged.</div>}
          {order.status === 'delivered' && <div className="muted">Delivered at {fmtTime(at.delivered)}. Get well soon!</div>}
        </div>
        <Icon name={order.status === 'delivered' ? 'check' : stopped ? 'x' : 'bike'} size={42} className="track-icon" />
      </div>

      {!stopped && (
        <div className="card pad timeline">
          {STATUS_STEPS.map((s, i) => (
            <div key={s} className={`tl-step ${i <= curIdx ? 'done' : ''} ${i === curIdx ? 'current' : ''}`}>
              <span className="tl-dot">{i <= curIdx ? '✓' : ''}</span>
              <div className="grow">{STATUS_LABEL[s]}</div>
              <span className="muted small">{at[s] ? fmtTime(at[s]) : ''}</span>
            </div>
          ))}
        </div>
      )}

      {isCustomer && order.status === 'delivered' && !order.rating && <RateOrder order={order} onRated={(o) => { setOrder(o); showToast('Thanks for rating!'); }} />}
      {order.rating && (
        <div className="card pad rated">
          <span>Your rating</span> <Stars value={order.rating} size={18} />
          {order.review && <p className="muted small">“{order.review}”</p>}
        </div>
      )}

      <div className="card pad">
        <div className="section-head">
          <div>
            <Link to={`/store/${order.store_id}`} className="store-link">{order.store_name}</Link>
            <div className="muted small">{order.store_address}, {order.store_area}</div>
          </div>
          <div className="row-gap">
            {order.store_phone && <a className="btn btn-ghost btn-sm" href={`tel:${order.store_phone}`}><Icon name="phone" size={14} /> Call</a>}
            {isCustomer && order.status === 'placed' && <button className="btn btn-danger btn-sm" onClick={cancel}>Cancel order</button>}
            {isCustomer && DONE.includes(order.status) && <button className="btn btn-ghost btn-sm" onClick={() => reorder(order.id)}><Icon name="refresh" size={14} /> Reorder</button>}
          </div>
        </div>
        <div className="list">
          {order.items.map((it) => (
            <div key={it.id} className="quote-line">
              <span className="grow">{it.name} × {it.qty}</span>
              <span>{inr(it.price * it.qty)}</span>
            </div>
          ))}
        </div>
        <div className="bill-row"><span>Item total</span><span>{inr(order.subtotal)}</span></div>
        <div className="bill-row"><span>Delivery fee</span><span>{order.delivery_fee ? inr(order.delivery_fee) : 'FREE'}</span></div>
        <div className="bill-row total"><span>{order.payment_method === 'cod' ? 'Pay on delivery (cash)' : 'Pay on delivery (UPI)'}</span><span>{inr(order.total)}</span></div>
        {order.mrp_total > order.subtotal && <div className="off small">Saved {inr(order.mrp_total - order.subtotal)} vs MRP</div>}
        <div className="muted small mt-s">Delivering to: {order.delivery_address} · {order.delivery_phone}</div>
        {order.prescription_id && <div className="muted small">Prescription #{order.prescription_id} shared with the pharmacy</div>}
      </div>
    </div>
  );
}
