// Finds pharmacies in an area so owners can find and claim their own listing.
// Uses Google Places (New) when GOOGLE_MAPS_API_KEY is set, otherwise free OpenStreetMap data.
// Results are fetched live and only cached briefly in memory. A listing is saved to our
// database only when its owner registers it (Google's terms allow keeping place IDs, not listing content).
import { HttpError } from '../db.js';
import { haversineKm } from './geo.js';

const UA = process.env.OSM_USER_AGENT || 'MedCart/1.0 (local development build)';
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const CACHE_MS = 30 * 60 * 1000;
const cache = new Map();
const inflight = new Map(); // Overpass queries still running, shared by identical searches

export const placesSource = () => (process.env.GOOGLE_MAPS_API_KEY ? 'google' : 'osm');

async function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return value;
}

// Nominatim's usage policy allows at most one request per second
let nextNominatim = 0;
async function nominatimTurn() {
  const wait = nextNominatim - Date.now();
  nextNominatim = Math.max(Date.now(), nextNominatim) + 1100;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

/** "Bhosari, Pune" -> { label, lat, lng, city, pincode } */
export function geocodeArea(text) {
  return cached(`geo:${text.toLowerCase()}`, async () => {
    await nominatimTurn();
    const params = new URLSearchParams({ q: text, format: 'json', limit: '1', countrycodes: 'in', addressdetails: '1' });
    let res;
    try {
      res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'en' },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new HttpError(502, 'Could not reach the map service. Check your internet connection and try again.');
    }
    if (!res.ok) throw new HttpError(502, 'Could not look up that area right now. Please try again in a moment.');
    const [hit] = await res.json();
    if (!hit) throw new HttpError(404, `Couldn't find "${text}". Try adding the city, for example "Bhosari, Pune".`);
    const a = hit.address || {};
    const city = a.city || a.town || a.village || a.state_district || '';
    return {
      label: [hit.name || a.suburb, city].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(', '),
      area: hit.name || a.suburb || text.split(',')[0].trim(),
      city: /pimpri|chinchwad|pune/i.test(city) ? 'Pune' : city,
      pincode: a.postcode || '',
      lat: Number(hit.lat),
      lng: Number(hit.lon),
    };
  });
}

/** Asks every Overpass server at once and resolves with the first valid answer (null if none). */
function overpass(query) {
  const one = async (url) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(60000),
    });
    const text = await res.text();
    // busy servers answer 502/504, broken mirrors answer 200 with an HTML error page
    if (!res.ok || !text.startsWith('{')) throw new Error(`Overpass ${res.status}`);
    return JSON.parse(text);
  };
  return Promise.any(OVERPASS_URLS.map(one)).catch(() => null);
}

/** Fallback when Overpass is down: Nominatim's own search (fewer results). */
async function nominatimPharmacies(center, q) {
  const d = q ? 0.08 : 0.03;
  const viewbox = [center.lng - d, center.lat + d, center.lng + d, center.lat - d].join(',');
  const found = new Map();
  for (const term of q ? [q] : ['pharmacy', 'chemist']) {
    await nominatimTurn();
    const params = new URLSearchParams({ q: term, format: 'json', limit: '50', viewbox, bounded: '1', addressdetails: '1', extratags: '1' });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    if (!res?.ok) continue;
    for (const x of await res.json()) {
      if (!x.name || !(['pharmacy', 'chemist'].includes(x.type) || /medical|chemist|pharma|drug/i.test(x.name))) continue;
      const a = x.address || {};
      const lat = Number(x.lat);
      const lng = Number(x.lon);
      found.set(`${x.osm_type}/${x.osm_id}`, {
        source: 'osm',
        source_id: `${x.osm_type}/${x.osm_id}`,
        name: x.name,
        address: [a.house_number, a.road, a.suburb || a.neighbourhood].filter(Boolean).join(', '),
        pincode: a.postcode || '',
        phone: (x.extratags?.phone || x.extratags?.['contact:phone'] || '').split(';')[0].trim(),
        opening_hours: x.extratags?.opening_hours || null,
        lat,
        lng,
        maps_url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      });
    }
  }
  return [...found.values()];
}

const regexEscape = (s) => s.replace(/[\\.*+?^${}()|[\]"]/g, '\\$&');

async function osmPharmacies(center, q) {
  const around = `(around:${q ? 8000 : 3000},${center.lat.toFixed(5)},${center.lng.toFixed(5)})`;
  const name = q ? `["name"~"${regexEscape(q)}",i]` : '';
  const query =
    `[out:json][timeout:25];(` +
    `nwr["amenity"="pharmacy"]${name}${around};nwr["shop"="chemist"]${name}${around};nwr["healthcare"="pharmacy"]${name}${around};` +
    `);out center tags 300;`;
  const key = `osm:${query}`;
  const hit = cache.get(key);
  let data = hit && Date.now() - hit.at < CACHE_MS ? hit.value : null;
  if (!data) {
    // Public Overpass servers can queue requests for a long time. Wait up to 20 s, then answer
    // from Nominatim; the Overpass result still lands in the cache for the next search.
    const full = inflight.get(key) ?? overpass(query).then((d) => {
      inflight.delete(key);
      if (d) cache.set(key, { at: Date.now(), value: d });
      return d;
    });
    inflight.set(key, full);
    data = await Promise.race([full, new Promise((r) => setTimeout(() => r(null), 20000))]);
    if (!data) return { places: await nominatimPharmacies(center, q), partial: true };
  }
  const seen = new Set();
  const places = [];
  for (const e of data.elements || []) {
    const t = e.tags || {};
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    const id = `${e.type}/${e.id}`;
    if (!t.name || !Number.isFinite(lat) || seen.has(id)) continue;
    seen.add(id);
    places.push({
      source: 'osm',
      source_id: id,
      name: t.name,
      address: [t['addr:housenumber'], t['addr:street'], t['addr:suburb'] || t['addr:neighbourhood'] || t['addr:place']].filter(Boolean).join(', ') || t['addr:full'] || '',
      pincode: t['addr:postcode'] || '',
      phone: (t.phone || t['contact:phone'] || t['contact:mobile'] || '').split(';')[0].trim(),
      opening_hours: t.opening_hours || null,
      lat,
      lng,
      maps_url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    });
  }
  return { places, partial: false };
}

const GOOGLE_FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.addressComponents', 'places.location',
  'places.nationalPhoneNumber', 'places.googleMapsUri', 'places.businessStatus', 'nextPageToken',
].join(',');

async function googlePharmacies(text, center, pages) {
  const places = [];
  let pageToken;
  for (let page = 0; page < pages; page++) {
    const body = {
      textQuery: text,
      includedType: 'pharmacy',
      pageSize: 20,
      regionCode: 'IN',
      languageCode: 'en',
      locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: 5000 } },
      ...(pageToken ? { pageToken } : {}),
    };
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': process.env.GOOGLE_MAPS_API_KEY, 'X-Goog-FieldMask': GOOGLE_FIELDS },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || `Google Places error ${res.status}`);
    for (const p of data.places || []) {
      if (p.businessStatus === 'CLOSED_PERMANENTLY' || !p.location) continue;
      places.push({
        source: 'google',
        source_id: p.id,
        name: p.displayName?.text || 'Pharmacy',
        address: p.formattedAddress || '',
        pincode: p.addressComponents?.find((c) => c.types?.includes('postal_code'))?.longText || '',
        phone: p.nationalPhoneNumber || '',
        opening_hours: null,
        lat: p.location.latitude,
        lng: p.location.longitude,
        maps_url: p.googleMapsUri || null,
      });
    }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  return places;
}

/**
 * Pharmacies around an area (or a GPS point), optionally filtered by name.
 * Returns { source, center, places, attribution, warning }.
 */
export async function findPharmacies({ area, lat, lng, q }) {
  const center = Number.isFinite(lat) && Number.isFinite(lng)
    ? { lat, lng, label: area || 'Your location', area: area || '', city: '', pincode: '' }
    : await geocodeArea(area);

  let source = placesSource();
  let warning = null;
  let places;
  if (source === 'google') {
    try {
      const text = q ? `${q} pharmacy ${center.label}` : `pharmacies in ${center.label}`;
      places = await cached(`g:${text}:${center.lat},${center.lng}`, () => googlePharmacies(text, center, q ? 1 : 3));
    } catch (err) {
      warning = `Google Maps search failed (${err.message}). Showing OpenStreetMap results instead.`;
      source = 'osm';
    }
  }
  if (source === 'osm') {
    const osm = await osmPharmacies(center, q);
    places = osm.places;
    if (osm.partial) warning = 'The map service is busy, so this list may be incomplete. Search again in a minute for the full list, or add your pharmacy manually.';
  }

  places = places
    .map((p) => ({ ...p, distance_km: Math.round(haversineKm(center.lat, center.lng, p.lat, p.lng) * 10) / 10 }))
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, 150);
  return {
    source,
    center,
    places,
    warning,
    attribution: source === 'google' ? 'Results from Google Maps' : 'Map data © OpenStreetMap contributors',
  };
}
