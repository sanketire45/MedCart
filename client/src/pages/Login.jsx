import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { safeNext } from '../utils.js';

export default function Login() {
  const { login } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [role, setRole] = useState(params.get('role') === 'partner' ? 'store_owner' : 'customer');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [needName, setNeedName] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await login({ phone, name, role });
      nav(safeNext(params.get('next')) || (user.role === 'store_owner' && role === 'store_owner' ? '/partner' : '/'), { replace: true });
    } catch (err) {
      if (err.data?.needName) setNeedName(true);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const fill = (p, r) => { setPhone(p); setRole(r); setNeedName(false); setError(null); };

  return (
    <div className="container page auth">
      <form className="card pad auth-card" onSubmit={submit}>
        <h1>Log in or sign up</h1>
        <div className="seg">
          <button type="button" className={role === 'customer' ? 'active' : ''} onClick={() => setRole('customer')}>I want medicines</button>
          <button type="button" className={role === 'store_owner' ? 'active' : ''} onClick={() => setRole('store_owner')}>I own a pharmacy</button>
        </div>
        <label className="field">
          <span>Mobile number</span>
          <div className="phone-input">
            <span>+91</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10-digit mobile number" inputMode="numeric" autoFocus />
          </div>
        </label>
        {(needName || phone.length === 10) && (
          <label className="field">
            <span>Your name {needName ? '' : <span className="muted small">(for new accounts)</span>}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
          </label>
        )}
        {error && <div className="note error">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || phone.length !== 10}>{busy ? 'Please wait…' : 'Continue'}</button>
        <p className="muted small">Demo mode: no OTP is sent. In production this step verifies the number with an SMS OTP.</p>
        <div className="demo-logins">
          <span className="muted small">Demo accounts:</span>
          <button type="button" className="chip chip-sm" onClick={() => fill('9999999999', 'customer')}>Customer · 9999999999</button>
          <button type="button" className="chip chip-sm" onClick={() => fill('9876500000', 'store_owner')}>Pharmacy owner · 9876500000</button>
        </div>
      </form>
    </div>
  );
}
