// Turns free text (OCR output or typed) into catalog medicines.
// Tolerant to OCR typos via Levenshtein similarity, uses strength (650, 40mg...)
// to pick the right variant, and reads dosage like "1-0-1 x 5 days" to suggest quantity.
import { db } from '../db.js';

const FORM_WORDS = new Set([
  'tab', 'tabs', 'tablet', 'tablets', 'cap', 'caps', 'capsule', 'capsules', 'syp', 'syr', 'syrup',
  'inj', 'injection', 'oint', 'ointment', 'gel', 'cream', 'susp', 'suspension', 'drop', 'drops',
  'sachet', 'powder', 'lotion', 'liquid', 'strip', 'strips',
]);
const NOISE = new Set([
  'mg', 'ml', 'mcg', 'gm', 'od', 'bd', 'bid', 'tds', 'tid', 'qid', 'hs', 'sos', 'stat', 'days', 'day',
  'after', 'before', 'food', 'meal', 'meals', 'morning', 'night', 'noon', 'for', 'week', 'weeks', 'once',
  'twice', 'daily', 'times', 'and', 'with', 'take', 'the', 'plus', 'rx', 'dr', 'doctor', 'patient', 'name',
  'age', 'sex', 'date', 'clinic', 'hospital', 'mbbs', 'reg', 'sig', 'duo', 'forte', 'sr', 'empty', 'stomach',
  'advice', 'review', 'diagnosis', 'fever', 'cough', 'cold', 'pain', 'per', 'each', 'dose', 'months', 'month',
  'tablet', 'generic',
]);

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

/** Lowercase tokens with hyphens joined ("Pan-D" -> "pand", "Taxim-O" -> "taximo"). */
function tokens(text) {
  return text
    .toLowerCase()
    .replace(/(\w)-(\w)/g, '$1$2')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(fixOcrDigits);
}

/** OCR often reads l/o/s as 1/0/5 inside words: "Paracetamo1" -> "paracetamol". */
function fixOcrDigits(t) {
  if (!/^[a-z]/.test(t) || (t.match(/[a-z]/g) || []).length < 4 || !/[015]/.test(t)) return t;
  return t.replace(/1/g, 'l').replace(/0/g, 'o').replace(/5/g, 's');
}

function keyWords(text) {
  return tokens(text).filter((t) => /^[a-z]{2,}$/.test(t) && !FORM_WORDS.has(t) && !NOISE.has(t));
}

function strengths(text) {
  return new Set((text.toLowerCase().match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => n >= 2));
}

let index = null;
export function invalidateMatcherIndex() {
  index = null;
}
function getIndex() {
  if (!index) {
    index = db.prepare('SELECT * FROM medicines').all().map((m) => {
      // products without a brand (generics, items owners add) are matched by their own name
      const brandSource = m.brand || m.name;
      return {
        med: m,
        brandWords: keyWords(brandSource),
        genericWords: keyWords(m.generic_name),
        strengths: strengths(`${m.name} ${m.generic_name}`),
      };
    });
  }
  return index;
}

/** How well a list of target words is present in the line's words (first word counts double). */
function wordsScore(targetWords, lineWords) {
  if (!targetWords.length || !lineWords.length) return 0;
  let total = 0;
  let weight = 0;
  targetWords.forEach((tw, i) => {
    const w = i === 0 ? 2 : 1;
    let best = 0;
    for (const lw of lineWords) {
      const s = similarity(tw, lw);
      if (s > best) best = s;
    }
    // short brand words like "pan" must match exactly, longer ones may have OCR typos
    if (tw.length <= 3 && best < 1) best = 0;
    if (best < 0.7) best = 0;
    total += best * w;
    weight += w;
  });
  return total / weight;
}

function parseDosage(line) {
  const l = line.toLowerCase();
  let perDay = null;
  let abbr = null;
  const freq = l.match(/\b([0-3](?:\.5)?|½)\s*[-–]\s*([0-3](?:\.5)?|½)\s*[-–]\s*([0-3](?:\.5)?|½)\b/);
  if (freq) {
    perDay = [freq[1], freq[2], freq[3]].reduce((s, x) => s + (x === '½' ? 0.5 : parseFloat(x)), 0);
  } else {
    abbr = l.match(/\b(qid|tds|tid|thrice|bd|bid|twice|od|hs|once|sos)\b/)?.[1] || null;
    perDay = { qid: 4, tds: 3, tid: 3, thrice: 3, bd: 2, bid: 2, twice: 2, od: 1, hs: 1, once: 1 }[abbr] ?? null;
  }

  let days = null;
  const d = l.match(/(\d+)\s*(?:days?|d\b)/);
  const w = l.match(/(\d+)\s*weeks?/);
  const mo = l.match(/(\d+)\s*months?/);
  if (d) days = parseInt(d[1], 10);
  else if (w) days = parseInt(w[1], 10) * 7;
  else if (mo) days = parseInt(mo[1], 10) * 30;

  if (!perDay && !days && !abbr) return null;
  return { text: [freq ? freq[0].replace(/\s/g, '') : abbr?.toUpperCase(), days ? `${days} days` : null].filter(Boolean).join(' · '), per_day: perDay, days };
}

/** Removes dosage numbers so "1-0-1 x 5 days" isn't mistaken for a 5mg strength. */
function stripDosage(line) {
  return line
    .replace(/\b\d(?:\.5)?\s*[-–]\s*\d(?:\.5)?\s*[-–]\s*\d(?:\.5)?\b/g, ' ')
    .replace(/\d+\s*(days?|weeks?|months?|d\b)/gi, ' ')
    .replace(/\d+\s*ml\b/gi, ' ')
    .replace(/^\s*\d+[.)]/, ' ');
}

/** Best catalog match for one line of text, or null. */
export function matchLine(line) {
  const clean = stripDosage(line);
  const lineWords = keyWords(clean);
  if (!lineWords.length) return null;
  const lineNums = strengths(clean);

  let best = null;
  for (const entry of getIndex()) {
    // also try the brand as one word, so OCR output "Montair-LC" still matches "Montair LC"
    const brand = Math.max(
      wordsScore(entry.brandWords, lineWords),
      entry.brandWords.length > 1 ? wordsScore([entry.brandWords.join('')], lineWords) : 0
    );
    const generic = wordsScore(entry.genericWords, lineWords) * 0.9;
    let score = Math.max(brand, generic);
    if (score === 0) continue;
    if (lineNums.size && entry.strengths.size) {
      const overlap = [...lineNums].some((n) => entry.strengths.has(n));
      score += overlap ? 0.1 : -0.15;
    }
    const better =
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) < 1e-9 && entry.med.mrp < best.med.mrp);
    if (better) best = { med: entry.med, score };
  }
  if (!best || best.score < 0.75) return null;
  return { medicine: best.med, confidence: Math.min(1, Math.round(best.score * 100) / 100) };
}

/** Looks like a prescription line for a medicine (so we can report it if unmatched). */
function looksLikeMedicineLine(line) {
  return /^\s*(\d+[.)]\s*)?(tab|tabs|tablet|cap|caps|capsule|syp|syr|syrup|inj|oint|gel|cream|drops?)\b/i.test(line);
}

/** Parses a whole prescription text into matched medicines with suggested quantities. */
export function parsePrescription(text) {
  const lines = String(text || '')
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const byId = new Map();
  const unmatched = [];
  for (const line of lines) {
    const m = matchLine(line);
    if (!m) {
      if (looksLikeMedicineLine(line)) unmatched.push(line);
      continue;
    }
    const med = m.medicine;
    const dosage = parseDosage(line);
    const qty = packsNeeded(med, dosage?.per_day, dosage?.days);
    const existing = byId.get(med.id);
    if (!existing || existing.confidence < m.confidence) {
      byId.set(med.id, { medicine: med, line, confidence: m.confidence, dosage, qty });
    }
  }
  return { items: [...byId.values()], unmatched };
}

/** Strips needed for perDay x days doses (1 when unknown, capped at 10). */
export function packsNeeded(med, perDay, days) {
  if (!perDay || !days || !med.pack_units) return 1;
  return Math.max(1, Math.min(10, Math.ceil((perDay * days) / med.pack_units)));
}

const FORM_PREFIX = { tablet: 'Tab', capsule: 'Cap', syrup: 'Syp', suspension: 'Susp', injection: 'Inj', drops: 'Drops', ointment: 'Oint', cream: 'Cream', gel: 'Gel' };

/**
 * Maps structured medicines read by the vision model onto catalog products.
 * Returns the same shape as parsePrescription(), plus a plain-text version for editing.
 */
export function mapAiMedicines(medicines) {
  const byId = new Map();
  const unmatched = [];
  const textLines = [];
  for (const m of medicines) {
    const num = m.strength?.match(/\d+(?:\.\d+)?/)?.[0];
    // skip the strength when the name already carries it ("Dolo 650" + "650 mg")
    const strength = m.strength && !(num && m.name.includes(num)) ? m.strength.replace(/\s+/g, '') : '';
    const query = [FORM_PREFIX[m.form] || '', m.name, strength].filter(Boolean).join(' ');
    const dosageText = [m.dosage, m.duration_days ? `${m.duration_days} days` : null, m.instructions].filter(Boolean).join(' · ');
    textLines.push([query, m.dosage, m.duration_days ? `x ${m.duration_days} days` : ''].filter(Boolean).join(' '));

    const match = matchLine(query) || matchLine(m.name);
    if (!match) {
      unmatched.push(query);
      continue;
    }
    const med = match.medicine;
    // the AI's own certainty caps the match confidence, so unsure readings get flagged for review
    const aiCap = { high: 1, medium: 0.85, low: 0.6 }[m.confidence] ?? 0.85;
    const item = {
      medicine: med,
      line: m.raw_text || query,
      confidence: Math.min(match.confidence, aiCap),
      dosage: dosageText ? { text: dosageText, per_day: m.times_per_day, days: m.duration_days } : null,
      qty: packsNeeded(med, m.times_per_day, m.duration_days),
    };
    const existing = byId.get(med.id);
    if (!existing || existing.confidence < item.confidence) byId.set(med.id, item);
  }
  return { items: [...byId.values()], unmatched, text: textLines.join('\n') };
}

/** Fuzzy "did you mean" search for the search box when nothing matched literally. */
export function fuzzySearch(query, limit = 8) {
  const qWords = keyWords(query);
  if (!qWords.length) return [];
  return getIndex()
    .map((e) => ({
      med: e.med,
      score: Math.max(
        ...qWords.map((q) => Math.max(...[...e.brandWords, ...e.genericWords].map((w) => similarity(q, w)), 0))
      ),
    }))
    .filter((x) => x.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.med);
}
