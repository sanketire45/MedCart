import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { AddButton, Empty, GenericBadge, Icon, MedIcon, RxBadge, SkeletonList } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { directionsUrl, fmtHours, initials, inr, pctOff, storeGradient } from '../utils.js';

export default function Store() {
  const { id } = useParams();
  const { location, cart } = useApp();
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('');
  const [cat, setCat] = useState('');

  useEffect(() => {
    if (!location) return;
    api(`/stores/${id}?${qs({ lat: location.lat, lng: location.lng })}`).then(setData);
  }, [id, location]);

  const categories = useMemo(() => [...new Set(data?.items.map((i) => i.category))], [data]);
  const items = useMemo(() => {
    const f = filter.toLowerCase();
    return (data?.items || []).filter(
      (i) => (!cat || i.category === cat) && (!f || `${i.name} ${i.generic_name}`.toLowerCase().includes(f))
    );
  }, [data, filter, cat]);

  if (!data) return <div className="container page"><SkeletonList rows={6} /></div>;
  const { store } = data;
  const cartHere = cart.store?.id === store.id && cart.items.length > 0;
  const cartTotal = cart.items.reduce((s, i) => s + i.price * i.qty, 0);
  const canOrder = store.is_open && store.deliverable;

  return (
    <div className="container page">
      <div className="store-hero card">
        <div className="store-hero-art" style={{ background: storeGradient(store.id) }}>{initials(store.name)}</div>
        <div className="grow">
          <h1>
            {store.name}{' '}
            {store.verified ? (
              <span className="badge badge-verified" title={`Drug licence ${store.license_no} checked by MedCart`}><Icon name="shield" size={12} /> Licence verified</span>
            ) : (
              <span className="badge badge-new" title="Recently joined. Licence check in progress.">New on MedCart</span>
            )}
          </h1>
          <div className="muted">{store.address}, {store.area}, {store.city}</div>
          <div className="store-meta">
            {store.rating_count > 0 ? (
              <>
                <span className="rating"><Icon name="star" size={12} /> {store.rating.toFixed(1)}</span>
                <span className="muted small">{store.rating_count.toLocaleString('en-IN')} ratings</span>
              </>
            ) : (
              <span className="rating rating-new">New</span>
            )}
            <span><Icon name="bike" size={14} /> {store.eta_mins} min · {store.distance_km} km</span>
            <span><Icon name="clock" size={14} /> {fmtHours(store.open_time, store.close_time)}</span>
            <span className="muted small">Lic. {store.license_no}</span>
          </div>
          <div className="row-gap mt-s">
            {store.phone && <a className="btn btn-ghost btn-sm" href={`tel:${store.phone}`}><Icon name="phone" size={14} /> Call</a>}
            <a className="btn btn-ghost btn-sm" href={directionsUrl(store.lat, store.lng)} target="_blank" rel="noreferrer"><Icon name="map" size={14} /> Directions</a>
          </div>
          {!store.is_open && <div className="note warn">This pharmacy is not accepting orders right now.</div>}
          {store.is_open && !store.deliverable && <div className="note warn">This pharmacy is too far to deliver to your location.</div>}
        </div>
      </div>

      <div className="browse-layout">
      <aside className="store-tools filters">
        <div className="input-icon">
          <Icon name="search" size={16} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Search in ${store.name}`} />
        </div>
        <div className="filters-label">Categories</div>
        <div className="chips">
          <button className={`chip ${!cat ? 'active' : ''}`} onClick={() => setCat('')}>All ({data.items.length})</button>
          {categories.map((c) => (
            <button key={c} className={`chip ${c === cat ? 'active' : ''}`} onClick={() => setCat(c === cat ? '' : c)}>{c}</button>
          ))}
        </div>
      </aside>

      <div className="browse-main">
      {items.length === 0 ? (
        <Empty title="Nothing matches" />
      ) : (
        <div className="card list med-grid">
          {items.map((m) => (
            <div key={m.id} className={`med-row ${m.stock === 0 ? 'dim' : ''}`}>
              <Link to={`/medicine/${m.id}`} className="med-main with-icon">
                <MedIcon form={m.form} size={42} />
                <div className="grow">
                  <div className="med-name">{m.name} {!!m.rx_required && <RxBadge />} {!!m.is_generic && <GenericBadge />}</div>
                  <div className="muted small">{m.generic_name} · {m.pack_size}</div>
                  {m.stock > 0 && m.stock <= 5 && <div className="low small">Only {m.stock} left</div>}
                </div>
              </Link>
              <div className="med-price">
                <span className="price">{inr(m.price)}</span> <s className="muted">{inr(m.mrp)}</s>
                {pctOff(m.price, m.mrp) > 0 && <span className="off"> {pctOff(m.price, m.mrp)}% off</span>}
              </div>
              <div className="med-actions">
                {canOrder ? <AddButton store={store} medicine={m} price={m.price} stock={m.stock} /> : <span className="muted small">Unavailable</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      </div>
      </div>

      {cartHere && (
        <Link to="/cart" className="cart-bar">
          <span>{cart.items.reduce((s, i) => s + i.qty, 0)} items · {inr(cartTotal)}</span>
          <span>View cart <Icon name="chevron" size={14} /></span>
        </Link>
      )}
    </div>
  );
}
