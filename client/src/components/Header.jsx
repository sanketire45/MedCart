import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { Icon } from './ui.jsx';

function LocationPicker() {
  const { meta, location, setLocation, showToast } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const useGps = () => {
    if (!navigator.geolocation) return showToast('Location not supported in this browser');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocation({ label: 'Current location', lat: p.coords.latitude, lng: p.coords.longitude });
        setOpen(false);
      },
      () => showToast('Could not get your location')
    );
  };

  return (
    <div className="loc" ref={ref}>
      <button className="loc-btn" onClick={() => setOpen((o) => !o)}>
        <Icon name="pin" size={16} />
        <span className="loc-label">{location?.label || 'Select location'}</span>
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="loc-menu">
          <button className="loc-item loc-gps" onClick={useGps}>
            <Icon name="locate" size={16} /> Use my current location
          </button>
          <div className="loc-head">Popular areas</div>
          {meta?.areas.map((a) => (
            <button
              key={a.label}
              className={`loc-item ${location?.label === a.label ? 'active' : ''}`}
              onClick={() => {
                setLocation(a);
                setOpen(false);
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const { user, logout, cart } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [menu, setMenu] = useState(false);
  const count = cart.items.reduce((s, i) => s + i.qty, 0);

  useEffect(() => {
    setQ(params.get('q') || '');
  }, [params]);

  return (
    <header className="header">
      <div className="container header-row">
        <Link to="/" className="logo">
          <span className="logo-mark">+</span> medcart
        </Link>
        <LocationPicker />
        <form
          className="header-search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
        >
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medicines, salts or health products" />
        </form>
        <nav className="header-nav">
          <NavLink to="/prescription" className="nav-link"><Icon name="upload" size={17} /><span>Upload Rx</span></NavLink>
          {user && <NavLink to="/orders" className="nav-link"><Icon name="file" size={17} /><span>Orders</span></NavLink>}
          {user?.role === 'store_owner' && <NavLink to="/partner" className="nav-link"><Icon name="store" size={17} /><span>Partner</span></NavLink>}
          <NavLink to="/cart" className="nav-link cart-link">
            <Icon name="cart" size={18} />
            <span>Cart</span>
            {count > 0 && <span className="cart-count">{count}</span>}
          </NavLink>
          {user ? (
            <div className="user-menu">
              <button className="nav-link" onClick={() => setMenu((m) => !m)}>
                <Icon name="user" size={17} /><span>{user.name.split(' ')[0]}</span>
              </button>
              {menu && (
                <div className="user-dropdown" onMouseLeave={() => setMenu(false)}>
                  <div className="muted small">+91 {user.phone}</div>
                  <Link to="/orders" onClick={() => setMenu(false)}>My orders</Link>
                  <Link to="/partner" onClick={() => setMenu(false)}>{user.role === 'store_owner' ? 'Partner dashboard' : 'List your pharmacy'}</Link>
                  <button onClick={() => { setMenu(false); logout(); nav('/'); }}>Log out</button>
                </div>
              )}
            </div>
          ) : (
            <Link to="/login" className="btn btn-primary btn-sm">Log in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
