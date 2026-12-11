import { lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Header, { BottomNav } from './components/Header.jsx';
import { Empty, GlobalOverlays, Spinner } from './components/ui.jsx';
import { useApp } from './context/AppContext.jsx';
import Home from './pages/Home.jsx';
import Search from './pages/Search.jsx';
import Medicine from './pages/Medicine.jsx';
import Store from './pages/Store.jsx';
import Prescription from './pages/Prescription.jsx';
import Cart from './pages/Cart.jsx';
import Orders from './pages/Orders.jsx';
import OrderDetail from './pages/OrderDetail.jsx';
import Login from './pages/Login.jsx';
import Partner from './pages/Partner.jsx';
import Account from './pages/Account.jsx';
// the map library is only loaded on the registration page
const RegisterStore = lazy(() => import('./pages/RegisterStore.jsx'));

/** Redirects to /login (and back afterwards) when not signed in. */
function RequireAuth({ children }) {
  const { user, authReady } = useApp();
  const loc = useLocation();
  if (!authReady) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return children;
}

function NotFound() {
  return (
    <div className="container page">
      <Empty icon="search" title="Page not found">
        <p>The page you are looking for doesn't exist.</p>
        <Link to="/" className="btn btn-primary">Go home</Link>
      </Empty>
    </div>
  );
}

export default function App() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
  }, [pathname, hash]);

  return (
    <>
      <Header />
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<Search />} />
          <Route path="/medicine/:id" element={<Medicine />} />
          <Route path="/store/:id" element={<Store />} />
          <Route path="/prescription" element={<RequireAuth><Prescription /></RequireAuth>} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/orders" element={<RequireAuth><Orders /></RequireAuth>} />
          <Route path="/orders/:id" element={<RequireAuth><OrderDetail /></RequireAuth>} />
          <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
          <Route path="/login" element={<Login />} />
          <Route path="/partner" element={<RequireAuth><Partner /></RequireAuth>} />
          <Route path="/register-store" element={<Suspense fallback={<Spinner />}><RegisterStore /></Suspense>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="container footer-grid">
          <div>
            <div className="logo small-logo"><span className="logo-mark">+</span><span className="logo-text">medcart</span></div>
            <p className="muted small">Compare medicine prices across your neighbourhood pharmacies and get them delivered in minutes.</p>
          </div>
          <div>
            <b>For customers</b>
            <Link to="/search">Browse medicines</Link>
            <Link to="/prescription">Upload prescription</Link>
            <Link to="/orders">Track orders</Link>
          </div>
          <div>
            <b>For pharmacies</b>
            <Link to="/partner">Partner dashboard</Link>
            <Link to="/register-store">Register your pharmacy</Link>
          </div>
          <div className="muted small">
            Demo build for local development. Prices and stores are sample data. Always follow your doctor's advice.
          </div>
        </div>
      </footer>
      <BottomNav />
      <GlobalOverlays />
    </>
  );
}
