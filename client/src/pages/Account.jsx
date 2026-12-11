import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, fetchFileUrl } from '../api.js';
import { Empty, Icon, Modal, Skeleton } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { fmtDate } from '../utils.js';

function Profile() {
  const { user, setUser, showToast } = useApp();
  const [name, setName] = useState(user.name);
  const [address, setAddress] = useState(user.address || '');
  const [saving, setSaving] = useState(false);
  const dirty = name !== user.name || address !== (user.address || '');

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const d = await api('/auth/me', { method: 'PATCH', body: { name, address } });
      setUser(d.user);
      showToast('Profile saved');
    } catch (err) {
      showToast(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card pad" onSubmit={save}>
      <h2>Profile</h2>
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Mobile number</span><input value={`+91 ${user.phone}`} disabled /></label>
      <label className="field">
        <span>Default delivery address</span>
        <textarea rows={3} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="House / flat no., building, street, landmark, pincode" />
      </label>
      <button className="btn btn-primary mt-s" disabled={!dirty || saving || !name.trim()}>{saving ? 'Saving…' : 'Save changes'}</button>
    </form>
  );
}

function Prescriptions() {
  const { confirm, showToast } = useApp();
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [viewing, setViewing] = useState(null);

  const load = () => api('/prescriptions').then((d) => setList(d.prescriptions));
  useEffect(() => {
    load();
  }, []);

  async function view(p) {
    try {
      const url = await fetchFileUrl(`/prescriptions/${p.id}/file`);
      setViewing({ url, pdf: p.mime_type === 'application/pdf', id: p.id });
    } catch (e) {
      showToast(e.message);
    }
  }

  async function remove(p) {
    const ok = await confirm({
      title: 'Delete this prescription?',
      message: 'The photo and the detected medicines will be permanently deleted.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/prescriptions/${p.id}`, { method: 'DELETE' });
      showToast('Prescription deleted');
      load();
    } catch (e) {
      showToast(e.message);
    }
  }

  return (
    <div className="card pad" id="prescriptions">
      <div className="section-head">
        <h2>My prescriptions</h2>
        <Link to="/prescription" className="btn btn-ghost btn-sm"><Icon name="upload" size={14} /> Upload new</Link>
      </div>
      {!list ? (
        <Skeleton h={60} />
      ) : list.length === 0 ? (
        <Empty icon="file" title="No prescriptions yet">Upload one to order medicines and refill it later in one tap.</Empty>
      ) : (
        <div className="list">
          {list.map((p) => (
            <div key={p.id} className="rx-row">
              <div className="rx-thumb"><Icon name="file" size={22} /></div>
              <div className="grow">
                <b>{p.doctor_name ? `Dr. ${p.doctor_name.replace(/^dr\.?\s*/i, '')}` : `Prescription #${p.id}`}</b>
                {p.engine === 'ai' && <span className="badge badge-ai">✦ AI</span>}
                <div className="muted small">
                  Uploaded {fmtDate(p.created_at)}{p.patient_name ? ` · for ${p.patient_name}` : ''}{p.order_count ? ` · used in ${p.order_count} order${p.order_count > 1 ? 's' : ''}` : ''}
                </div>
                {p.medicines.length > 0 && <div className="small clamp">{p.medicines.join(', ')}</div>}
              </div>
              <div className="row-gap">
                <button className="btn btn-ghost btn-sm" onClick={() => view(p)}>View</button>
                <button className="btn btn-primary btn-sm" onClick={() => nav(`/prescription?id=${p.id}`)}><Icon name="refresh" size={14} /> Refill</button>
                {!p.order_count && <button className="icon-btn" onClick={() => remove(p)} aria-label="Delete"><Icon name="trash" size={16} /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {viewing && (
        <Modal title={`Prescription #${viewing.id}`} onClose={() => setViewing(null)}>
          {viewing.pdf ? (
            <a className="btn btn-primary" href={viewing.url} target="_blank" rel="noreferrer">Open PDF</a>
          ) : (
            <img src={viewing.url} alt="Prescription" className="rx-full" />
          )}
        </Modal>
      )}
    </div>
  );
}

export default function Account() {
  const { user, logout } = useApp();
  const nav = useNavigate();
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) setTimeout(() => document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' }), 300);
  }, [hash]);

  return (
    <div className="container page narrow">
      <div className="account-head">
        <span className="avatar avatar-lg">{user.name[0]?.toUpperCase()}</span>
        <div className="grow">
          <h1>{user.name}</h1>
          <div className="muted">+91 {user.phone}{user.role === 'store_owner' ? ' · Pharmacy partner' : ''}</div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => { logout(); nav('/'); }}>Log out</button>
      </div>
      <div className="account-links">
        <Link to="/orders" className="card"><Icon name="file" /> My orders</Link>
        <Link to="/prescription" className="card"><Icon name="camera" /> Upload prescription</Link>
        <Link to="/partner" className="card"><Icon name="store" /> {user.role === 'store_owner' ? 'Partner dashboard' : 'List your pharmacy'}</Link>
      </div>
      <Profile />
      <Prescriptions />
    </div>
  );
}
