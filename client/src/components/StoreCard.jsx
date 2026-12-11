import { Link } from 'react-router-dom';
import { fmtHours, initials, storeGradient } from '../utils.js';
import { Icon } from './ui.jsx';

export default function StoreCard({ store }) {
  const closed = !store.is_open;
  const far = store.deliverable === false;
  return (
    <Link to={`/store/${store.id}`} className={`store-card ${closed || far ? 'dim' : ''}`}>
      <div className="store-cover" style={{ background: storeGradient(store.id) }}>
        <span className="store-initials">{initials(store.name)}</span>
        {closed && <span className="cover-tag">Closed now</span>}
        {!closed && far && <span className="cover-tag">Too far to deliver</span>}
        {!closed && !far && <span className="cover-tag eta"><Icon name="bike" size={14} /> {store.eta_mins} min</span>}
      </div>
      <div className="store-body">
        <div className="store-title">
          <h3>{store.name}</h3>
          {store.rating_count > 0 ? <span className="rating"><Icon name="star" size={12} /> {store.rating.toFixed(1)}</span> : <span className="rating rating-new">New</span>}
        </div>
        <div className="muted small">{store.area} · {store.distance_km} km</div>
        <div className="muted small">{fmtHours(store.open_time, store.close_time)} · {store.item_count} products</div>
      </div>
    </Link>
  );
}
