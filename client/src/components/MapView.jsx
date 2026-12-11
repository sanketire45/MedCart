// Small Leaflet map (OpenStreetMap tiles) for finding and pinning pharmacies.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const pinIcon = (cls, label) =>
  L.divIcon({
    className: '',
    html: `<div class="map-pin ${cls}"><span>${label ?? ''}</span></div>`,
    iconSize: [28, 36],
    iconAnchor: [14, 34],
  });

/**
 * markers: [{ id, lat, lng, title, state: 'default' | 'active' | 'registered' }]
 * pin: { lat, lng } draggable marker (with onPinMove); onMapClick(lat, lng) for "click to place".
 */
export default function MapView({ center, zoom = 14, markers = [], onMarkerClick, pin, onPinMove, onMapClick, className = '' }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const pinRef = useRef(null);
  const handlers = useRef({});
  handlers.current = { onMarkerClick, onPinMove, onMapClick };

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: true, scrollWheelZoom: true }).setView([center.lat, center.lng], zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(m);
    m.on('click', (e) => handlers.current.onMapClick?.(e.latlng.lat, e.latlng.lng));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // the container may have been laid out after the map was created
    const t = setTimeout(() => m.invalidateSize(), 150);
    return () => {
      clearTimeout(t);
      m.remove();
      map.current = null;
      pinRef.current = null; // belonged to the removed map
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    map.current?.setView([center.lat, center.lng], map.current.getZoom() < zoom - 2 ? zoom : map.current.getZoom(), { animate: true });
  }, [center.lat, center.lng, zoom]);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    markers.forEach((mk, i) => {
      const marker = L.marker([mk.lat, mk.lng], {
        icon: pinIcon(mk.state || 'default', mk.state === 'registered' ? '✓' : i + 1),
        title: mk.title,
        zIndexOffset: mk.state === 'active' ? 1000 : 0,
        keyboard: true,
      });
      marker.on('click', () => handlers.current.onMarkerClick?.(mk.id));
      marker.bindTooltip(mk.title, { direction: 'top', offset: [0, -30] });
      g.addLayer(marker);
    });
  }, [markers]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!pin) {
      pinRef.current?.remove();
      pinRef.current = null;
      return;
    }
    if (!pinRef.current || !m.hasLayer(pinRef.current)) {
      pinRef.current = L.marker([pin.lat, pin.lng], { icon: pinIcon('own', ''), draggable: !!onPinMove, zIndexOffset: 2000 }).addTo(m);
      pinRef.current.on('dragend', (e) => {
        const p = e.target.getLatLng();
        handlers.current.onPinMove?.(p.lat, p.lng);
      });
    } else {
      pinRef.current.setLatLng([pin.lat, pin.lng]);
    }
  }, [pin?.lat, pin?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className={`map ${className}`} />;
}
