import { Router } from 'express';
import { db } from '../db.js';
import { createSession, publicUser, requireAuth } from '../lib/auth.js';

const router = Router();

// Demo login: phone + name. Logging in as a pharmacy partner upgrades the account
// (a partner can still order medicines like any customer).
router.post('/auth/login', (req, res) => {
  const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
  const name = String(req.body.name || '').trim();
  const role = req.body.role === 'store_owner' ? 'store_owner' : 'customer';
  if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });

  let user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (!user) {
    if (!name) return res.status(400).json({ error: 'Looks like you are new here. Please enter your name.', needName: true });
    const id = db.prepare('INSERT INTO users (name, phone, role) VALUES (?, ?, ?)').run(name, phone, role).lastInsertRowid;
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  } else if (role === 'store_owner' && user.role !== 'store_owner') {
    db.prepare("UPDATE users SET role = 'store_owner' WHERE id = ?").run(user.id);
    user.role = 'store_owner';
  }
  res.json({ token: createSession(user.id), user: publicUser(user) });
});

router.get('/auth/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/auth/logout', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.json({ ok: true });
});

router.patch('/auth/me', requireAuth, (req, res) => {
  const name = req.body.name?.trim() || req.user.name;
  const address = req.body.address?.trim() ?? req.user.address;
  db.prepare('UPDATE users SET name = ?, address = ? WHERE id = ?').run(name, address, req.user.id);
  res.json({ user: publicUser({ ...req.user, name, address }) });
});

export default router;
