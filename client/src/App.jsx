import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Header from './components/Header.jsx';
import { GlobalOverlays, Spinner } from './components/ui.jsx';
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

/** Redirects to /login (and back afterwards) when not signed in. */
function RequireAuth({ children }) {
  const { user, authReady } = useApp();
  const loc = useLocation();
  if (!authReady) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return children;
}

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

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
          <Route path="/login" element={<Login />} />
          <Route path="/partner" element={<RequireAuth><Partner /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="container">
          <b>medcart</b> · Compare medicine prices across your neighbourhood pharmacies · Demo data for local development
        </div>
      </footer>
      <GlobalOverlays />
    </>
  );
}
