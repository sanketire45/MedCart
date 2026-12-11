export const inr = (n) =>
  n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const pctOff = (price, mrp) => (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);

export const STATUS_STEPS = ['placed', 'accepted', 'packed', 'out_for_delivery', 'delivered'];

export const STATUS_LABEL = {
  placed: 'Order placed',
  accepted: 'Accepted by pharmacy',
  packed: 'Packed',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  rejected: 'Rejected by pharmacy',
  cancelled: 'Cancelled',
};

// SQLite stores UTC "YYYY-MM-DD HH:MM:SS"
export const parseDate = (s) => new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
export const fmtTime = (s) => parseDate(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const fmtDate = (s) =>
  parseDate(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const fmtHours = (open, close) => {
  if (open === '00:00' && close === '23:59') return 'Open 24 hours';
  const f = (t) => {
    const [h, m] = t.split(':').map(Number);
    return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
  };
  return `${f(open)} – ${f(close)}`;
};

export const initials = (name) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

// Stable pastel gradient per store
export const storeGradient = (id) => {
  const hues = [158, 200, 24, 280, 340, 45, 180, 120, 220, 0];
  const h = hues[id % hues.length];
  return `linear-gradient(135deg, hsl(${h} 70% 88%), hsl(${(h + 30) % 360} 75% 78%))`;
};

/** Draws a typed sample prescription on a canvas so the OCR flow can be tried without a real one. */
export function makeSamplePrescription() {
  const c = document.createElement('canvas');
  c.width = 1100;
  c.height = 900;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#111';
  g.font = 'bold 42px Arial';
  g.fillText('Dr. A. Kulkarni, MBBS, MD', 60, 80);
  g.font = '28px Arial';
  g.fillText('City Care Clinic, FC Road, Pune', 60, 125);
  g.fillText('Patient: Rahul S.     Age: 34     Date: 12/12/2026', 60, 200);
  g.fillRect(60, 225, 980, 3);
  g.font = 'bold 56px Georgia';
  g.fillText('Rx', 60, 310);
  g.font = '36px Arial';
  const lines = [
    '1. Tab Dolo 650          1-0-1 x 5 days',
    '2. Tab Azithral 500      1-0-0 x 3 days',
    '3. Tab Pan 40            1-0-0 x 5 days',
    '4. Syp Ascoril LS        5 ml TDS',
    '5. Tab Montair LC        0-0-1 x 10 days',
  ];
  lines.forEach((l, i) => g.fillText(l, 80, 390 + i * 80));
  g.font = 'italic 30px Georgia';
  g.fillText('Signature', 820, 840);
  return new Promise((resolve) => c.toBlob((b) => resolve(new File([b], 'sample-prescription.png', { type: 'image/png' })), 'image/png'));
}

/** Only allow in-app redirect targets like "/cart" (not "//evil.com" or full URLs). */
export const safeNext = (p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? p : null);

/**
 * Prepares a prescription for upload: phone photos are often 5–15 MB, so images are
 * resized to max 2000px and re-encoded as JPEG. PDFs are sent as-is.
 */
export async function prepareUpload(file) {
  if (file.type === 'application/pdf') return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image format is not supported. Please upload a JPG or PNG (on iPhone, set Camera → Formats → Most Compatible).');
  }
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 3 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  return new File([blob], (file.name || 'prescription').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
}

export const FORM_ICON = {
  tablet: '💊', capsule: '💊', syrup: '🧴', suspension: '🧴', liquid: '🧴', gel: '🧴', cream: '🧴', ointment: '🧴',
  balm: '🫙', drops: '💧', injection: '💉', sachet: '🥤', powder: '🥤', device: '🩺', other: '🩹',
};

export const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

/** "★ 4.3", or "New" for a store nobody has rated yet. */
export const storeRating = (s) => (s.rating_count > 0 ? `★ ${Number(s.rating).toFixed(1)}` : 'New');
