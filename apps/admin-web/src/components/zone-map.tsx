'use client';

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export type ZoneCircle = { lat: number; lng: number; radiusM: number; name: string };

type Props = {
  center: { lat: number; lng: number } | null;
  radiusM: number;
  minR: number;
  maxR: number;
  onCenter: (lat: number, lng: number) => void;
  onRadius: (r: number) => void;
  /** Isi branch ke baaki zones (sirf dikhane ke liye, grey) */
  others?: ZoneCircle[];
};

const INDIA: L.LatLngTuple = [22.5, 79];
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

const pin = L.divIcon({
  className: '',
  html: '<div style="width:22px;height:22px;border-radius:50%;background:#4f46e5;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);cursor:grab"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});
const handle = L.divIcon({
  className: '',
  html: '<div title="Drag to change the range" style="width:16px;height:16px;border-radius:4px;background:#fff;border:3px solid #4f46e5;box-shadow:0 1px 3px rgba(0,0,0,.4);cursor:ew-resize"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/** Circle ke poorab (east) wale kinare par handle ki jagah */
function edgeOf(c: L.LatLng, r: number): L.LatLng {
  const dLng = r / (111_320 * Math.cos((c.lat * Math.PI) / 180));
  return L.latLng(c.lat, c.lng + dLng);
}

/**
 * Zone map (OpenStreetMap): map par click = zone ki jagah, pin khiskao = jagah badlo,
 * circle ke kinare ka chhota dabba kheencho = range (meter) badlo. Neela circle = jahan se
 * attendance lagegi; bahar se app check-in mana hai.
 */
export default function ZoneMap({ center, radiusM, minR, maxR, onCenter, onRadius, others = [] }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<{ marker: L.Marker; circle: L.Circle; edge: L.Marker } | null>(null);
  const othersLayer = useRef<L.LayerGroup | null>(null);
  const cb = useRef({ onCenter, onRadius, minR, maxR });
  cb.current = { onCenter, onRadius, minR, maxR };

  // Map ek baar banta hai
  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { scrollWheelZoom: true }).setView(
      center ? [center.lat, center.lng] : INDIA,
      center ? 17 : 5,
    );
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) =>
      cb.current.onCenter(round6(e.latlng.lat), round6(e.latlng.lng)),
    );
    othersLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    // Modal khulne ke baad size sahi ho
    const t = setTimeout(() => m.invalidateSize(), 150);
    return () => {
      clearTimeout(t);
      m.remove();
      map.current = null;
      layers.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Jagah / range badle toh pin, circle, handle
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!center) {
      if (layers.current) {
        layers.current.marker.remove();
        layers.current.circle.remove();
        layers.current.edge.remove();
        layers.current = null;
      }
      return;
    }
    const c = L.latLng(center.lat, center.lng);
    if (!layers.current) {
      const circle = L.circle(c, {
        radius: radiusM,
        color: '#4f46e5',
        weight: 2,
        fillColor: '#6366f1',
        fillOpacity: 0.18,
      }).addTo(m);
      const marker = L.marker(c, { icon: pin, draggable: true, title: 'Drag to move the zone' }).addTo(m);
      const edge = L.marker(edgeOf(c, radiusM), { icon: handle, draggable: true }).addTo(m);
      marker.on('drag', () => {
        const p = marker.getLatLng();
        circle.setLatLng(p);
        edge.setLatLng(edgeOf(p, circle.getRadius()));
      });
      marker.on('dragend', () => {
        const p = marker.getLatLng();
        cb.current.onCenter(round6(p.lat), round6(p.lng));
      });
      const radiusFromEdge = () => {
        const d = marker.getLatLng().distanceTo(edge.getLatLng());
        return Math.min(cb.current.maxR, Math.max(cb.current.minR, Math.round(d)));
      };
      edge.on('drag', () => circle.setRadius(radiusFromEdge()));
      edge.on('dragend', () => {
        const r = radiusFromEdge();
        edge.setLatLng(edgeOf(marker.getLatLng(), r));
        cb.current.onRadius(r);
      });
      layers.current = { marker, circle, edge };
      m.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: 18 });
      return;
    }
    const { marker, circle, edge } = layers.current;
    marker.setLatLng(c);
    circle.setLatLng(c);
    circle.setRadius(radiusM);
    edge.setLatLng(edgeOf(c, radiusM));
    if (!m.getBounds().contains(circle.getBounds())) {
      m.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: 18 });
    }
  }, [center?.lat, center?.lng, radiusM]); // eslint-disable-line react-hooks/exhaustive-deps

  // Baaki zones (grey)
  useEffect(() => {
    const g = othersLayer.current;
    if (!g) return;
    g.clearLayers();
    for (const z of others) {
      L.circle([z.lat, z.lng], {
        radius: z.radiusM,
        color: '#64748b',
        weight: 1,
        dashArray: '4 4',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(g);
    }
  }, [others]);

  return <div ref={box} className="h-80 w-full overflow-hidden rounded-lg border border-line" />;
}
