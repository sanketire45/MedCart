import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { AddButton, Empty, GenericBadge, Icon, RxBadge, Spinner } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { inr, pctOff } from '../utils.js';

export function MedicineRow({ m }) {
  return (
    <div className="med-row">
      <Link to={`/medicine/${m.id}`} className="med-main">
        <div className="med-name">
          {m.name} {!!m.rx_required && <RxBadge />} {!!m.is_generic && <GenericBadge />}
        </div>
        <div className="muted small">{m.generic_name}</div>
        <div className="muted small">{m.manufacturer} · {m.pack_size}</div>
      </Link>
      <div className="med-price">
        {m.min_price != null ? (
          <>
            <div>
              <span className="price">{inr(m.min_price)}</span> <s className="muted">{inr(m.mrp)}</s>
              {pctOff(m.min_price, m.mrp) > 0 && <span className="off"> {pctOff(m.min_price, m.mrp)}% off</span>}
            </div>
            <div className="muted small">
              Lowest at {m.best_store.name} · {m.store_count} {m.store_count === 1 ? 'store' : 'stores'} nearby
            </div>
          </>
        ) : (
          <div className="muted small">Not available nearby · MRP {inr(m.mrp)}</div>
        )}
      </div>
      <div className="med-actions">
        {m.best_store && <AddButton store={m.best_store} medicine={m} price={m.min_price} />}
        <Link to={`/medicine/${m.id}`} className="link-strong small">Compare {m.store_count > 1 ? `${m.store_count} prices` : ''}</Link>
      </div>
    </div>
  );
}

export default function Search() {
  const { meta, location } = useApp();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!location) return;
    setData(null);
    api(`/medicines/search?${qs({ q, category, lat: location.lat, lng: location.lng })}`).then(setData);
  }, [q, category, location]);

  const setCategory = (c) => setParams(qs({ q, category: c === category ? '' : c }));

  return (
    <div className="container page">
      <h1 className="page-title">{q ? <>Results for “{q}”</> : category || 'All medicines'}</h1>
      <div className="chips">
        {meta?.categories.map((c) => (
          <button key={c} className={`chip ${c === category ? 'active' : ''}`} onClick={() => setCategory(c)}>{c}</button>
        ))}
      </div>
      {!data ? (
        <Spinner />
      ) : data.results.length === 0 ? (
        <Empty title="No medicines found">Try the brand name, salt (e.g. “paracetamol”) or upload your prescription.</Empty>
      ) : (
        <>
          {data.fuzzy && (
            <div className="note"><Icon name="search" size={16} /> No exact match for “{q}”. Showing similar names.</div>
          )}
          <div className="card list">
            {data.results.map((m) => <MedicineRow key={m.id} m={m} />)}
          </div>
        </>
      )}
    </div>
  );
}
