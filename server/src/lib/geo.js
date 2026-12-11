// Location helpers: distance, delivery ETA and fee.

export const DEFAULT_LOCATION = { label: 'Shivajinagar, Pune', lat: 18.5308, lng: 73.8475 };

// Areas offered in the location picker (demo city: Pune)
export const AREAS = [
  { label: 'Shivajinagar, Pune', lat: 18.5308, lng: 73.8475 },
  { label: 'Kothrud, Pune', lat: 18.5074, lng: 73.8077 },
  { label: 'Deccan, Pune', lat: 18.5167, lng: 73.8415 },
  { label: 'Baner, Pune', lat: 18.559, lng: 73.7868 },
  { label: 'Aundh, Pune', lat: 18.558, lng: 73.8075 },
  { label: 'Wakad, Pune', lat: 18.5987, lng: 73.765 },
  { label: 'Koregaon Park, Pune', lat: 18.5362, lng: 73.894 },
  { label: 'Viman Nagar, Pune', lat: 18.5679, lng: 73.9143 },
  { label: 'Kharadi, Pune', lat: 18.5515, lng: 73.9348 },
  { label: 'Hadapsar, Pune', lat: 18.5089, lng: 73.926 },
  { label: 'Hinjewadi, Pune', lat: 18.5913, lng: 73.7389 },
  { label: 'Pimpri, Pune', lat: 18.6279, lng: 73.8009 },
  { label: 'Bhosari, Pune', lat: 18.621, lng: 73.8501 },
];

export const MAX_RADIUS_KM = 12;
export const FREE_DELIVERY_ABOVE = 299;

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Reads ?lat=&lng= (or body.lat/lng); falls back to the default city centre. */
export function parseLocation(src = {}) {
  const lat = parseFloat(src.lat);
  const lng = parseFloat(src.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return { lat: DEFAULT_LOCATION.lat, lng: DEFAULT_LOCATION.lng };
}

export function etaMins(store, km) {
  // pack time + ~4 min per km by bike + handoff buffer
  return Math.round((store.prep_mins ?? 10) + km * 4 + 5);
}

export function deliveryFee(subtotal, km) {
  if (subtotal >= FREE_DELIVERY_ABOVE) return 0;
  return Math.min(60, Math.round(15 + km * 5));
}

/** Adds distance_km, eta_mins and deliverable to a store row. */
export function withDistance(store, loc) {
  const km = haversineKm(loc.lat, loc.lng, store.lat, store.lng);
  return {
    ...store,
    distance_km: Math.round(km * 10) / 10,
    eta_mins: etaMins(store, km),
    deliverable: km <= MAX_RADIUS_KM,
  };
}

export const round2 = (n) => Math.round(n * 100) / 100;
