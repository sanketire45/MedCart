import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import { Icon, RxBadge } from './ui.jsx';

/** Closes a popover when clicking outside of it. */
function useOutsideClose(ref, onClose) {
  useEffect(() => {
    const handle = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [ref, onClose]);
}

function LocationPicker() {
  const { meta, location, setLocation, showToast } = useApp();
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const ref = useRef(null);
  useOutsideClose(ref, () => setOpen(false));

  const useGps = () => {
    if (!navigator.geolocation) return showToast('Location is not supported in this browser');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocation({ label: 'Current location', lat: p.coords.latitude, lng: p.coords.longitude });
        setLocating(false);
        setOpen(false);
      },
      () => {
        setLocating(false);
        showToast('Could not get your location. Pick an area instead.');
      },
      { timeout: 10000 }
    );
  };

  return (
    <div className="loc" ref={ref}>
      <button className="loc-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="pin" size={16} />
        <span className="loc-text">
          <span className="loc-small">Deliver to</span>
          <span className="loc-label">{location?.label || 'Select location'}</span>
        </span>
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="loc-menu">
          <button className="loc-item loc-gps" onClick={useGps} disabled={locating}>
            <Icon name="locate" size={16} /> {locating ? 'Finding you…' : 'Use my current location'}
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

function SearchBox() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const ref = useRef(null);
  useOutsideClose(ref, () => setOpen(false));

  useEffect(() => {
    setQ(params.get('q') || '');
  }, [params]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      api(`/medicines/suggest?q=${encodeURIComponent(q.trim())}`)
        .then((d) => {
          setSuggestions(d.suggestions);
          setActive(-1);
        })
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const go = (path) => {
    setOpen(false);
    nav(path);
  };

  return (
    <form
      className="header-search"
      ref={ref}
      onSubmit={(e) => {
        e.preventDefault();
        if (active >= 0 && suggestions[active]) go(`/medicine/${suggestions[active].id}`);
        else if (q.trim()) go(`/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <Icon name="search" size={18} />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(suggestions.length - 1, a + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Search medicines, salts or health products"
        aria-label="Search medicines"
      />
      {open && suggestions.length > 0 && (
        <div className="suggest">
          {suggestions.map((s, i) => (
            <button type="button" key={s.id} className={i === active ? 'active' : ''} onMouseEnter={() => setActive(i)} onClick={() => go(`/medicine/${s.id}`)}>
              <Icon name="search" size={14} />
              <span className="grow">
                <b>{s.name}</b> {!!s.rx_required && <RxBadge />}
                <span className="muted small block">{s.generic_name}</span>
              </span>
            </button>
          ))}
          <button type="submit" className="suggest-all">See all results for “{q.trim()}”</button>
        </div>
      )}
    </form>
  );
}

function UserMenu() {
  const { user, logout } = useApp();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutsideClose(ref, () => setOpen(false));
  return (
    <div className="user-menu" ref={ref}>
      <button className="nav-link" onClick={() => setOpen((m) => !m)} aria-expanded={open} title="Account">
        <span className="avatar">{user.name[0]?.toUpperCase()}</span>
        <span className="nav-text">{user.name.split(' ')[0]}</span>
      </button>
      {open && (
        <div className="user-dropdown" onClick={() => setOpen(false)}>
          <div className="dropdown-head">
            <b>{user.name}</b>
            <span className="muted small">+91 {user.phone}</span>
          </div>
          <Link to="/account"><Icon name="user" size={16} /> Account & addresses</Link>
          <Link to="/orders"><Icon name="file" size={16} /> My orders</Link>
          <Link to="/account#prescriptions"><Icon name="file" size={16} /> My prescriptions</Link>
          <Link to={user.role === 'store_owner' ? '/partner' : '/register-store'}><Icon name="store" size={16} /> {user.role === 'store_owner' ? 'Partner dashboard' : 'Register your pharmacy'}</Link>
          <button onClick={() => { logout(); nav('/'); }}><Icon name="x" size={16} /> Log out</button>
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const { user, cart } = useApp();
  const count = cart.items.reduce((s, i) => s + i.qty, 0);

  return (
    <header className="header">
      <div className="container header-row">
        <Link to="/" className="logo" aria-label="MedCart home">
          <span className="logo-mark">+</span>
          <span className="logo-text">medcart</span>
        </Link>
        <LocationPicker />
        <SearchBox />
        <nav className="header-nav">
          <NavLink to="/prescription" className="nav-link" title="Upload prescription"><Icon name="upload" size={17} /><span className="nav-text">Upload Rx</span></NavLink>
          {user && <NavLink to="/orders" className="nav-link nav-secondary" title="My orders"><Icon name="file" size={17} /><span className="nav-text">Orders</span></NavLink>}
          {user?.role === 'store_owner' && <NavLink to="/partner" className="nav-link nav-secondary" title="Partner dashboard"><Icon name="store" size={17} /><span className="nav-text">Partner</span></NavLink>}
          <NavLink to="/cart" className="nav-link cart-link" title="Cart">
            <Icon name="cart" size={18} />
            <span className="nav-text">Cart</span>
            {count > 0 && <span className="cart-count">{count}</span>}
          </NavLink>
          {user ? <UserMenu /> : <Link to="/login" className="btn btn-primary btn-sm">Log in</Link>}
        </nav>
      </div>
    </header>
  );
}

/** App-style tab bar shown on phones. */
export function BottomNav() {
  const { cart, user } = useApp();
  const { pathname } = useLocation();
  const count = cart.items.reduce((s, i) => s + i.qty, 0);
  if (pathname.startsWith('/partner')) return null;
  const tabs = [
    ['/', 'home', 'Home'],
    ['/search', 'grid', 'Browse'],
    ['/prescription', 'camera', 'Upload Rx'],
    ['/cart', 'cart', 'Cart'],
    [user ? '/account' : '/login', 'user', user ? 'Account' : 'Log in'],
  ];
  return (
    <nav className="bottom-nav">
      {tabs.map(([to, icon, label]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
          <span className="bn-icon">
            <Icon name={icon} size={20} />
            {to === '/cart' && count > 0 && <span className="cart-count">{count}</span>}
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
