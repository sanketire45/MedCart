import { useEffect } from 'react';
// Shared small UI pieces: icons, add/qty button, badges, modal, toast, loaders.
import { useApp } from '../context/AppContext.jsx';
import { FORM_ICON } from '../utils.js';

const PATHS = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  cart: <><circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h3l2.7 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" /></>,
  pin: <><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  upload: <><path d="M12 16V4" /><path d="m6 10 6-6 6 6" /><path d="M4 20h16" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor" stroke="none" />,
  store: <><path d="M4 10v10h16V10" /><path d="M3 4h18l-1.5 6h-15z" /><path d="M10 20v-5h4v5" /></>,
  file: <><path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4" /><path d="M9 12h6M9 16h6" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  bike: <><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /><path d="M6 17h6l3-7h3M9 10h4" /></>,
  rupee: <><path d="M7 4h10M7 8h10M7 4c6 0 6 8 0 8l7 8" /></>,
  swap: <><path d="M7 7h13l-4-4" /><path d="M17 17H4l4 4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>,
  chevron: <path d="m9 6 6 6-6 6" />,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  locate: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="7" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>,
  sparkle: <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" /></>,
  refresh: <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  map: <><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z" /><path d="M9 4v14M15 6v14" /></>,
  home: <><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  alert: <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>,
};

export function Icon({ name, size = 18, className = '' }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

/** Product thumbnail: a tinted tile with an icon for the dosage form. */
export function MedIcon({ form, size = 48 }) {
  return (
    <span className={`med-icon form-${form || 'other'}`} style={{ width: size, height: size, fontSize: size * 0.45 }} aria-hidden="true">
      {FORM_ICON[form] || '💊'}
    </span>
  );
}

export function Skeleton({ h = 16, w = '100%', r = 8, style }) {
  return <span className="skeleton" style={{ height: h, width: w, borderRadius: r, ...style }} />;
}

export function SkeletonList({ rows = 5 }) {
  return (
    <div className="card list">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row">
          <Skeleton h={48} w={48} r={12} />
          <div className="grow">
            <Skeleton h={14} w="45%" />
            <Skeleton h={12} w="70%" style={{ marginTop: 8 }} />
          </div>
          <Skeleton h={32} w={80} />
        </div>
      ))}
    </div>
  );
}

export function Stars({ value, onChange, size = 22 }) {
  return (
    <span className="stars" role={onChange ? 'radiogroup' : undefined}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={n <= value ? 'on' : ''}
          style={{ fontSize: size }}
          disabled={!onChange}
          onClick={() => onChange?.(n)}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
        >
          ★
        </button>
      ))}
    </span>
  );
}

export const RxBadge = () => <span className="badge badge-rx" title="Prescription required">Rx</span>;
export const GenericBadge = () => <span className="badge badge-generic">Generic</span>;

export function Spinner({ label }) {
  return (
    <div className="spinner-wrap">
      <span className="spinner" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function Empty({ icon = 'search', title, children }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={28} /></div>
      <h3>{title}</h3>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

export function QtyStepper({ qty, onChange, max = 20 }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(qty - 1)} aria-label="Decrease">−</button>
      <span>{qty}</span>
      <button type="button" onClick={() => onChange(Math.min(max, qty + 1))} aria-label="Increase" disabled={qty >= max}>+</button>
    </div>
  );
}

/** "ADD" button that turns into a qty stepper once the item is in the cart for this store. */
export function AddButton({ store, medicine, price, stock }) {
  const { qtyInCart, addToCart, setQty } = useApp();
  const qty = qtyInCart(store.id, medicine.id);
  if (stock === 0) return <span className="oos">Out of stock</span>;
  if (qty > 0) return <QtyStepper qty={qty} max={Math.min(20, stock ?? 20)} onChange={(q) => setQty(medicine.id, q)} />;
  return (
    <button type="button" className="btn-add" onClick={() => addToCart(store, medicine, price)}>
      ADD
    </button>
  );
}

export function Modal({ title, children, onClose, actions }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

/** Global overlays: replace-cart confirmation, confirm dialogs, toast. */
export function GlobalOverlays() {
  const { pending, confirmPending, cancelPending, cart, toast, dialog, closeDialog } = useApp();
  return (
    <>
      {dialog && (
        <Modal
          title={dialog.title}
          onClose={() => closeDialog(false)}
          actions={
            <>
              <button className="btn btn-ghost" onClick={() => closeDialog(false)}>{dialog.cancelLabel || 'Cancel'}</button>
              <button className={`btn ${dialog.danger ? 'btn-danger-solid' : 'btn-primary'}`} onClick={() => closeDialog(true)} autoFocus>
                {dialog.confirmLabel || 'Confirm'}
              </button>
            </>
          }
        >
          {dialog.message}
        </Modal>
      )}
      {pending && (
        <Modal
          title="Replace cart items?"
          onClose={cancelPending}
          actions={
            <>
              <button className="btn btn-ghost" onClick={cancelPending}>No</button>
              <button className="btn btn-primary" onClick={confirmPending}>Yes, start fresh</button>
            </>
          }
        >
          Your cart has medicines from <b>{cart.store?.name}</b>. Orders are delivered from one pharmacy at a time —
          discard them and add from <b>{pending.store.name}</b>?
        </Modal>
      )}
      {toast && <div className="toast"><Icon name="check" size={16} /> {toast}</div>}
    </>
  );
}
