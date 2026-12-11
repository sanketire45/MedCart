import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './db.js';
import { seedIfEmpty } from './seed.js';
import { attachUser } from './lib/auth.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import prescriptionRoutes from './routes/prescriptions.js';
import orderRoutes from './routes/orders.js';
import ownerRoutes from './routes/owner.js';
import partnerRoutes from './routes/partners.js';

if (seedIfEmpty()) console.log('Seeded demo pharmacies, medicines and inventory.');

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(attachUser);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api', authRoutes, catalogRoutes, prescriptionRoutes, orderRoutes, partnerRoutes, ownerRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// In production, serve the built React app from the same server
const clientDist = path.resolve(ROOT, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 10 MB)' : status >= 500 && !err.expose ? 'Something went wrong' : err.message;
  res.status(status).json({ error: message });
});

const PORT = process.env.API_PORT || 4000;
app.listen(PORT, () => console.log(`MedCart API running on http://localhost:${PORT}`));
