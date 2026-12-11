import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { AddButton, Empty, GenericBadge, Icon, MedIcon, RxBadge, SkeletonList } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { inr, pctOff, storeRating } from '../utils.js';

export default function Medicine() {
  const { id } = useParams();
  const { location } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!location) return;
    setData(null);
    api(`/medicines/${id}?${qs({ lat: location.lat, lng: location.lng })}`).then(setData).catch((e) => setError(e.message));
  }, [id, location]);

  if (error) return <div className="container page"><Empty title={error} /></div>;
  if (!data) return <div className="container page"><SkeletonList rows={4} /></div>;
  const { medicine: m, offers, substitutes } = data;
  const inStock = offers.filter((o) => o.stock > 0);
  const low = inStock[0]?.price;
  const high = inStock[inStock.length - 1]?.price;
  const cheaperSubs = substitutes.filter((s) => s.min_price != null && (low == null || s.min_price < low));

  return (
    <div className="container page med-layout">
      <div className="med-hero card">
        <MedIcon form={m.form} size={96} />
        <div className="grow">
          <h1>{m.name}</h1>
          <div className="med-tags">
            {!!m.rx_required && <><RxBadge /> <span className="muted small">Prescription required</span></>}
            {!!m.is_generic && <GenericBadge />}
            <span className="muted small">{m.category}</span>
          </div>
          <dl className="facts">
            <div><dt>Composition</dt><dd>{m.generic_name}</dd></div>
            <div><dt>Manufacturer</dt><dd>{m.manufacturer}</dd></div>
            <div><dt>Pack</dt><dd>{m.pack_size}</dd></div>
            <div><dt>MRP</dt><dd>{inr(m.mrp)}</dd></div>
          </dl>
        </div>
        {low != null && (
          <div className="price-range">
            <div className="muted small">Nearby price range</div>
            <div className="big">{inr(low)}{high !== low && <> – {inr(high)}</>}</div>
            <div className="off">Save up to {pctOff(low, m.mrp)}% vs MRP</div>
          </div>
        )}
      </div>

      {cheaperSubs.length > 0 && (
        <div className="subs">
          <h2><Icon name="swap" /> Same composition, lower price</h2>
          <div className="subs-grid">
            {cheaperSubs.map((s) => (
              <Link key={s.id} to={`/medicine/${s.id}`} className="sub-card">
                <div className="med-name">{s.name} {!!s.is_generic && <GenericBadge />}</div>
                <div className="muted small">{s.manufacturer} · {s.pack_size}</div>
                <div><span className="price">{inr(s.min_price)}</span>{low != null && <span className="off"> save {inr(low - s.min_price)}</span>}</div>
              </Link>
            ))}
          </div>
          <p className="muted small">Ask your doctor or pharmacist before switching brands.</p>
        </div>
      )}

      <section className="offers">
      <h2>Compare prices at {offers.length} nearby {offers.length === 1 ? 'pharmacy' : 'pharmacies'}</h2>
      {offers.length === 0 ? (
        <Empty icon="store" title="Not stocked by pharmacies near you">Try a substitute above or change your location.</Empty>
      ) : (
        <div className="card list">
          {offers.map((o, i) => (
            <div key={o.store.id} className={`offer-row ${o.stock === 0 ? 'dim' : ''}`}>
              <div className="grow">
                <Link to={`/store/${o.store.id}`} className="store-link">{o.store.name}</Link>
                {i === 0 && o.stock > 0 && <span className="badge badge-best">Lowest price</span>}
                <div className="muted small">
                  {o.store.area} · {o.store.distance_km} km · <Icon name="clock" size={12} /> {o.store.eta_mins} min · {storeRating(o.store)}
                </div>
              </div>
              <div className="offer-price">
                <span className="price">{inr(o.price)}</span>
                {pctOff(o.price, m.mrp) > 0 && <div className="off small">{pctOff(o.price, m.mrp)}% off</div>}
              </div>
              <AddButton store={o.store} medicine={m} price={o.price} stock={o.stock} />
            </div>
          ))}
        </div>
      )}
      </section>
    </div>
  );
}
