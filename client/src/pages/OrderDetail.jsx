import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Icon, Spinner } from '../components/ui.jsx';
import { fmtDate, fmtTime, inr, parseDate, STATUS_LABEL, STATUS_STEPS } from '../utils.js';

const DONE = ['delivered', 'rejected', 'cancelled'];

export default function OrderDetail() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);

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

  if (error) return <div className="container page"><Empty title={error} /></div>;
  if (!order) return <Spinner />;

  const at = Object.fromEntries(order.events.map((e) => [e.status, e.created_at]));
  const stopped = ['rejected', 'cancelled'].includes(order.status);
  const curIdx = STATUS_STEPS.indexOf(order.status);
  const eta = new Date(parseDate(order.created_at).getTime() + order.eta_mins * 60000);

  async function cancel() {
    if (!window.confirm('Cancel this order?')) return;
    const d = await api(`/orders/${order.id}/cancel`, { method: 'POST' }).catch((e) => setError(e.message));
    if (d) setOrder(d.order);
  }

  return (
    <div className="container page narrow">
      <div className="track-head card pad">
        <div>
          <div className="muted small">Order #{order.id} · {fmtDate(order.created_at)}</div>
          <h1>{STATUS_LABEL[order.status]}</h1>
          {!stopped && order.status !== 'delivered' && (
            <div className="muted">Estimated arrival by <b>{eta.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b></div>
          )}
          {order.status === 'rejected' && <div className="muted">The pharmacy couldn't fulfil this order. You haven't been charged.</div>}
        </div>
        <Icon name={order.status === 'delivered' ? 'check' : 'bike'} size={42} className="track-icon" />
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

      <div className="card pad">
        <div className="section-head">
          <div>
            <b>{order.store_name}</b>
            <div className="muted small">{order.store_address}, {order.store_area} · {order.store_phone}</div>
          </div>
          {order.status === 'placed' && <button className="btn btn-ghost btn-sm" onClick={cancel}>Cancel order</button>}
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
        <div className="off small">Saved {inr(order.mrp_total - order.subtotal)} vs MRP</div>
        <div className="muted small mt-s">Delivering to: {order.delivery_address} · {order.delivery_phone}</div>
      </div>
      <Link to="/orders" className="link-strong">← All orders</Link>
    </div>
  );
}
