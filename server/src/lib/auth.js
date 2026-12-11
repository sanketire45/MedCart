// Minimal session auth: phone + name login issues a random bearer token.
// (Production: replace with OTP verification over SMS.)
import crypto from 'node:crypto';
import { db } from '../db.js';

export function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  return token;
}

export function attachUser(req, _res, next) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const user = db
      .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
      .get(header.slice(7));
    if (user) {
      req.user = user;
      req.token = header.slice(7);
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue' });
  next();
}

export function requireOwner(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in to continue' });
  if (req.user.role !== 'store_owner') return res.status(403).json({ error: 'Pharmacy partner account required' });
  next();
}

export const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, address: u.address });
