// `npm run reset-db`: delete the database and uploads, then reseed. Stop the server first.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
for (const f of ['medcart.db', 'medcart.db-wal', 'medcart.db-shm']) {
  fs.rmSync(path.join(root, 'data', f), { force: true });
}
fs.rmSync(path.join(root, 'uploads'), { recursive: true, force: true });

const { seedIfEmpty } = await import('./seed.js');
seedIfEmpty();
console.log('Database reset and seeded with demo data.');
