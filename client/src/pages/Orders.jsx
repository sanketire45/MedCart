import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Empty, Spinner } from '../components/ui.jsx';
import { fmtDate, inr, STATUS_LABEL } from '../utils.js';

export default function Orders() {
  const [orders, setOrders] = useState(null);
  useEffect(() => {
    api('/orders').then((d) => setOrders(d.orders));
  }, []);

  if (!orders) return <Spinner />;
  return (
    <div className="container page narrow">
      <h1 className="page-title">My orders</h1>
      {orders.length === 0 ? (
        <Empty icon="file" title="No orders yet"><Link to="/" className="link-strong">Start shopping</Link></Empty>
      ) : (
        <div className="order-list">
          {orders.map((o) => (
            <Link key={o.id} to={`/orders/${o.id}`} className="card order-card">
              <div className="grow">
                <div className="quote-title"><b>{o.store_name}</b> <span className={`status status-${o.status}`}>{STATUS_LABEL[o.status]}</span></div>
                <div className="muted small">Order #{o.id} · {fmtDate(o.created_at)}</div>
                <div className="small clamp">{o.items_summary}</div>
              </div>
              <div className="big">{inr(o.total)}</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
