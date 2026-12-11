// Turns a distributor bill (AI or OCR text) or a CSV export from billing software
// into catalog medicines with quantities, ready for the owner to review.
import { HttpError } from '../db.js';
import { matchLine } from './matcher.js';

const FORM_PREFIX = { tablet: 'Tab', capsule: 'Cap', syrup: 'Syp', suspension: 'Susp', injection: 'Inj', drops: 'Drops', ointment: 'Oint', cream: 'Cream', gel: 'Gel' };
const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Minimal CSV parser: quoted fields, commas or semicolons, CRLF. */
export function parseCsv(text) {
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEADERS = {
  name: /^(item|product|medicine|name|description|particulars|item ?name|product ?name)\b/i,
  qty: /^(qty|quantity|stock|closing|units|strips|packs|bal)/i,
  free: /^(free|scheme|sch)/i,
  mrp: /^mrp/i,
};

export function rowsFromCsv(text) {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  if (!rows.length) throw new HttpError(400, 'The file is empty');
  const head = rows[0].map((h) => h.trim());
  const col = (re) => head.findIndex((h) => re.test(h));
  let idx = { name: col(HEADERS.name), qty: col(HEADERS.qty), free: col(HEADERS.free), mrp: col(HEADERS.mrp) };
  let body = rows.slice(1);
  if (idx.name < 0) {
    // no header row: assume name, quantity, MRP
    idx = { name: 0, qty: 1, free: -1, mrp: 2 };
    body = rows;
  }
  if (body.length > 2000) throw new HttpError(400, 'That file is too long. Split it into files of up to 2000 rows.');
  return body.map((r) => ({
    text: (r[idx.name] || '').trim(),
    qty: idx.qty >= 0 ? (num(r[idx.qty]) ?? 0) + (idx.free >= 0 ? num(r[idx.free]) ?? 0 : 0) : null,
    mrp: idx.mrp >= 0 ? num(r[idx.mrp]) : null,
    confidence: null,
  }));
}

/** OCR text from a bill photo: one candidate per line; quantity guessed from the numbers on the line. */
export function rowsFromOcrText(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 3 && l.length < 120 && /[a-z]{3}/i.test(l))
    .map((l) => ({ text: l, qty: null, mrp: null, confidence: null }));
}

export function rowsFromAiInvoice(items) {
  return items.map((it) => {
    const n = it.strength?.match(/\d+(?:\.\d+)?/)?.[0];
    const strength = it.strength && !(n && it.name.includes(n)) ? it.strength.replace(/\s+/g, '') : '';
    return {
      text: [FORM_PREFIX[it.form] || '', it.name, strength].filter(Boolean).join(' '),
      raw: it.raw_text,
      qty: it.quantity == null ? null : it.quantity + (it.free_quantity || 0),
      mrp: it.mrp,
      confidence: { high: 1, medium: 0.85, low: 0.6 }[it.confidence] ?? 0.85,
    };
  });
}

/** Guess a pack quantity from a bill line: a whole number that isn't the strength or a price. */
function guessQty(line, med) {
  const own = new Set(`${med.name} ${med.generic_name}`.match(/\d+(?:\.\d+)?/g) || []);
  const candidates = [...line.matchAll(/(?<![\d.])(\d{1,3})(?![\d.]|\s*(?:mg|mcg|ml|gm?|%|'s|s\b|x\b))/gi)]
    .map((m) => m[1])
    .filter((n) => !own.has(n))
    .map(Number)
    .filter((n) => n > 0 && n <= 500);
  return candidates[0] ?? null;
}

/** Match rows to the catalog, merging repeats. Returns { items, unmatched }. */
export function matchRows(rows) {
  const byId = new Map();
  const unmatched = [];
  for (const r of rows) {
    if (!r.text) continue;
    const m = matchLine(r.text);
    if (!m) {
      // only report lines that look like products (letters and a number), not addresses or totals
      if (/[a-z]{3}/i.test(r.text) && /\d/.test(r.text) && !/total|gst|amount|invoice|bill|phone|date|tax|round/i.test(r.text)) {
        unmatched.push(r.raw || r.text);
      }
      continue;
    }
    const qty = Math.max(1, Math.round(r.qty ?? guessQty(r.text, m.medicine) ?? 10));
    const confidence = Math.min(m.confidence, r.confidence ?? 1);
    const prev = byId.get(m.medicine.id);
    if (prev) prev.qty += qty;
    else byId.set(m.medicine.id, { medicine: m.medicine, qty, line: r.raw || r.text, confidence });
  }
  return { items: [...byId.values()], unmatched: unmatched.slice(0, 20) };
}
