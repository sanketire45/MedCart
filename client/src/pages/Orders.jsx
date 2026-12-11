import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Icon, SkeletonList } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { fmtDate, inr, STATUS_LABEL } from '../utils.js';

const ACTIVE = ['placed', 'accepted', 'packed', 'out_for_delivery'];

/** Puts a past order's items (at today's prices) back in the cart. */
export function useReorder() {
  const { addItems, showToast } = useApp();
  const nav = useNavigate();
  return useCallback(
    async (orderId) => {
      try {
        const d = await api(`/orders/${orderId}/reorder`);
        if (!d.store.is_open) return showToast(`${d.store.name} is not taking orders right now`);
        const ok = d.items.filter((i) => i.available);
        if (!ok.length) return showToast('None of these items are in stock right now');
        addItems(
          d.store,
          ok.map((i) => ({ medicine_id: i.id, name: i.name, form: i.form, pack_size: i.pack_size, mrp: i.mrp, price: i.price, qty: i.qty, rx_required: !!i.rx_required })),
          { prescriptionId: d.prescription_id || undefined, replace: true }
        );
        if (ok.length < d.items.length) showToast(`${d.items.length - ok.length} item(s) are out of stock and were left out`);
        nav('/cart');
      } catch (e) {
        showToast(e.message);
      }
    },
    [addItems, showToast, nav]
  );
}

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const reorder = useReorder();

  useEffect(() => {
    let timer;
    const load = () =>
      api('/orders').then((d) => {
        setOrders(d.orders);
        // keep active orders' status fresh
        if (d.orders.some((o) => ACTIVE.includes(o.status))) timer = setTimeout(load, 8000);
      });
    load();
    return () => clearTimeout(timer);
  }, []);

  if (!orders) return <div className="container page narrow"><h1 className="page-title">My orders</h1><SkeletonList rows={4} /></div>;
  const active = orders.filter((o) => ACTIVE.includes(o.status));
  const past = orders.filter((o) => !ACTIVE.includes(o.status));

  const card = (o) => (
    <div key={o.id} className="card order-card">
      <Link to={`/orders/${o.id}`} className="order-main">
        <div className="quote-title"><b>{o.store_name}</b> <span className={`status status-${o.status}`}>{STATUS_LABEL[o.status]}</span></div>
        <div className="muted small">Order #{o.id} · {fmtDate(o.created_at)}</div>
        <div className="small clamp">{o.items_summary}</div>
      </Link>
      <div className="order-side">
        <div className="big">{inr(o.total)}</div>
        {o.status === 'delivered' && !o.rating && <Link to={`/orders/${o.id}#rate`} className="link-strong small">★ Rate order</Link>}
        {o.rating && <span className="small muted">You rated {'★'.repeat(o.rating)}</span>}
        {!ACTIVE.includes(o.status) && (
          <button className="btn btn-ghost btn-sm" onClick={() => reorder(o.id)}><Icon name="refresh" size={14} /> Reorder</button>
        )}
      </div>
    </div>
  );

  return (
    <div className="container page narrow">
      <h1 className="page-title">My orders</h1>
      {orders.length === 0 ? (
        <Empty icon="file" title="No orders yet">
          <p>Your orders will show up here.</p>
          <Link to="/" className="btn btn-primary">Start shopping</Link>
        </Empty>
      ) : (
        <>
          {active.length > 0 && (
            <>
              <h3 className="list-label">In progress</h3>
              <div className="order-list">{active.map(card)}</div>
            </>
          )}
          {past.length > 0 && (
            <>
              <h3 className="list-label">Past orders</h3>
              <div className="order-list">{past.map(card)}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
