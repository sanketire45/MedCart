// Global app state: logged-in user, delivery location + meta, and the cart.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setToken, getToken } from '../api.js';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const load = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};

const EMPTY_CART = { store: null, items: [], prescriptionId: null };

export function AppProvider({ children }) {
  // ---- auth
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(!getToken());

  useEffect(() => {
    if (!getToken()) return;
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch(() => setToken(null))
      .finally(() => setAuthReady(true));
  }, []);

  const login = useCallback(async (payload) => {
    const d = await api('/auth/login', { method: 'POST', body: payload });
    setToken(d.token);
    setUser(d.user);
    return d.user;
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    setUser(null);
  }, []);

  // ---- location + meta
  const [meta, setMeta] = useState(null);
  const [location, setLocationState] = useState(() => load('medcart_location', null));

  useEffect(() => {
    api('/meta').then((m) => {
      setMeta(m);
      setLocationState((cur) => cur ?? m.defaultLocation);
    });
  }, []);

  const setLocation = useCallback((loc) => {
    setLocationState(loc);
    localStorage.setItem('medcart_location', JSON.stringify(loc));
  }, []);

  // ---- cart (one pharmacy at a time, like food delivery apps)
  const [cart, setCart] = useState(() => load('medcart_cart', EMPTY_CART));
  const [pending, setPending] = useState(null); // add that needs "replace cart?" confirmation
  const [toast, setToast] = useState(null);

  useEffect(() => {
    localStorage.setItem('medcart_cart', JSON.stringify(cart));
  }, [cart]);

  const toastTimer = useRef(null);
  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  // ---- in-app confirm dialog: `if (await confirm({...}))`
  const [dialog, setDialog] = useState(null);
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ ...opts, resolve })), []);
  const closeDialog = useCallback(
    (answer) => {
      dialog?.resolve(answer);
      setDialog(null);
    },
    [dialog]
  );

  const storeInfo = (s) => ({ id: s.id, name: s.name, area: s.area });

  const applyAdd = useCallback(
    ({ store, items, prescriptionId, replace }) => {
      setCart((c) => {
        const base = replace || !c.store || c.store.id !== store.id ? { ...EMPTY_CART, store: storeInfo(store) } : c;
        const next = [...base.items];
        for (const it of items) {
          const idx = next.findIndex((x) => x.medicine_id === it.medicine_id);
          if (idx >= 0) next[idx] = { ...next[idx], qty: Math.min(20, next[idx].qty + it.qty) };
          else next.push(it);
        }
        return { ...base, items: next, prescriptionId: prescriptionId ?? base.prescriptionId };
      });
      showToast(items.length === 1 ? `Added ${items[0].name}` : `Added ${items.length} items to cart`);
    },
    [showToast]
  );

  /** Add medicines from a store. Asks before mixing pharmacies. */
  const addItems = useCallback(
    (store, items, { prescriptionId, replace = false } = {}) => {
      const req = { store, items, prescriptionId, replace };
      if (!replace && cart.store && cart.store.id !== store.id && cart.items.length) setPending(req);
      else applyAdd(req);
    },
    [cart, applyAdd]
  );

  const addToCart = useCallback(
    (store, med, price, qty = 1) =>
      addItems(store, [
        { medicine_id: med.id, name: med.name, form: med.form, pack_size: med.pack_size, mrp: med.mrp, price, qty, rx_required: !!med.rx_required },
      ]),
    [addItems]
  );

  const setQty = useCallback((medicineId, qty) => {
    setCart((c) => {
      const items = qty <= 0 ? c.items.filter((i) => i.medicine_id !== medicineId) : c.items.map((i) => (i.medicine_id === medicineId ? { ...i, qty } : i));
      return items.length ? { ...c, items } : EMPTY_CART;
    });
  }, []);

  const clearCart = useCallback(() => setCart(EMPTY_CART), []);

  /** Keep cart prices in step with the server's live bill (owners can change prices). */
  const syncCartPrices = useCallback((lines) => {
    setCart((c) => {
      let changed = false;
      const items = c.items.map((i) => {
        const l = lines.find((x) => x.medicine_id === i.medicine_id);
        if (l && l.price !== i.price) {
          changed = true;
          return { ...i, price: l.price, mrp: l.mrp };
        }
        return i;
      });
      return changed ? { ...c, items } : c;
    });
  }, []);
  const setCartPrescription = useCallback((id) => setCart((c) => ({ ...c, prescriptionId: id })), []);

  const qtyInCart = useCallback(
    (storeId, medicineId) => (cart.store?.id === storeId ? cart.items.find((i) => i.medicine_id === medicineId)?.qty || 0 : 0),
    [cart]
  );

  const value = useMemo(
    () => ({
      user, setUser, authReady, login, logout,
      meta, location, setLocation,
      cart, addToCart, addItems, setQty, clearCart, setCartPrescription, qtyInCart, syncCartPrices,
      pending, confirmPending: () => { applyAdd({ ...pending, replace: true }); setPending(null); }, cancelPending: () => setPending(null),
      toast, showToast,
      dialog, confirm, closeDialog,
    }),
    [user, authReady, login, logout, meta, location, setLocation, cart, addToCart, addItems, setQty, clearCart, setCartPrescription, qtyInCart, syncCartPrices, pending, applyAdd, toast, showToast, dialog, confirm, closeDialog]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
