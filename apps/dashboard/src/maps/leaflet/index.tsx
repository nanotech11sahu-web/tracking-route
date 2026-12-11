import L from 'leaflet';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Circle, MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { glide } from '../glide';
import type { CircleProps, LatLng, MapAdapter, MapConfig, MapHandle, MapViewProps, MarkerProps, PolygonProps, PolylineProps } from '../types';

let config: MapConfig = { provider: 'OSM' };
export const configure = (c: MapConfig) => (config = c);

function Bridge({ handle, onClick, onViewChange, onUserMove }: { handle: React.Ref<MapHandle>; onClick?: MapViewProps['onClick']; onViewChange?: MapViewProps['onViewChange']; onUserMove?: () => void }) {
  const map = useMap();
  useImperativeHandle(handle, () => ({
    fitBounds: (pts, padding = 60, maxZoom = 16) => pts.length && map.fitBounds(L.latLngBounds(pts), { padding: [padding, padding], maxZoom, animate: true }),
    panTo: (lat, lng, zoom) => (zoom ? map.flyTo([lat, lng], zoom, { duration: 0.6 }) : map.panTo([lat, lng], { animate: true, duration: 0.4 })),
    setZoom: (z) => map.setZoom(z),
    getZoom: () => map.getZoom(),
  }));
  const emit = () => {
    const b = map.getBounds();
    onViewChange?.({ zoom: map.getZoom(), bounds: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() } });
  };
  useMapEvents({ click: (e) => onClick?.(e.latlng.lat, e.latlng.lng), moveend: emit, zoomend: emit, dragstart: () => onUserMove?.() });
  useEffect(() => {
    emit();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, []);
  return null;
}

const MapView = forwardRef<MapHandle, MapViewProps>(({ center, zoom, className, children, onClick, onViewChange, onUserMove }, ref) => (
  <MapContainer center={center} zoom={zoom} className={className} zoomControl={false} preferCanvas={false} attributionControl>
    <TileLayer url={config.tileUrl ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'} attribution={config.attribution ?? '&copy; OpenStreetMap contributors'} maxZoom={19} />
    <Bridge handle={ref} onClick={onClick} onViewChange={onViewChange} onUserMove={onUserMove} />
    {children}
  </MapContainer>
));

function MapMarker({ position, html, size = 36, tooltip, card, cardSide = 'top', onClick, zIndex, glide: shouldGlide = true, draggable, onDragEnd }: MarkerProps) {
  const ref = useRef<L.Marker>(null);
  const last = useRef<LatLng>(position);
  const icon = useMemo(() => L.divIcon({ className: 'ft-marker', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }), [html, size]);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const from = last.current;
    last.current = position;
    if (!shouldGlide) return void m.setLatLng(position);
    return glide(from, position, (p) => m.setLatLng(p));
  }, [position[0], position[1]]);
  return (
    <Marker
      ref={ref}
      position={last.current}
      icon={icon}
      zIndexOffset={zIndex ?? 0}
      draggable={draggable}
      keyboard
      eventHandlers={{ click: () => onClick?.(), dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); onDragEnd?.(ll.lat, ll.lng); } }}
    >
      {card ? (
        <Tooltip permanent interactive direction={cardSide} offset={cardSide === 'top' ? [0, -size / 2 - 2] : cardSide === 'bottom' ? [0, size / 2 + 2] : cardSide === 'left' ? [-size / 2 - 2, 0] : [size / 2 + 2, 0]} className="ft-map-card">{card}</Tooltip>
      ) : (
        tooltip && <Tooltip direction="top" offset={[0, -size / 2]}>{tooltip}</Tooltip>
      )}
    </Marker>
  );
}

function MapPolyline({ points, color, weight = 5, opacity = 0.9, dashed, tooltip, onHover }: PolylineProps) {
  return (
    <Polyline
      positions={points}
      pathOptions={{ color, weight, opacity, dashArray: dashed ? '8 10' : undefined, lineCap: 'round', lineJoin: 'round' }}
      eventHandlers={{ mouseover: () => onHover?.(true), mouseout: () => onHover?.(false) }}
    >
      {tooltip && <Tooltip sticky>{tooltip}</Tooltip>}
    </Polyline>
  );
}

function MapCircle({ center, radiusM, color, fillOpacity = 0.12, dashed, tooltip }: CircleProps) {
  return (
    <Circle center={center} radius={radiusM} pathOptions={{ color, weight: 2, fillOpacity, dashArray: dashed ? '6 6' : undefined }}>
      {tooltip && <Tooltip>{tooltip}</Tooltip>}
    </Circle>
  );
}

function MapPolygon({ ring, color, fillOpacity = 0.12, dashed, tooltip }: PolygonProps) {
  return (
    <Polygon positions={ring} pathOptions={{ color, weight: 2, fillOpacity, dashArray: dashed ? '6 6' : undefined }}>
      {tooltip && <Tooltip>{tooltip}</Tooltip>}
    </Polygon>
  );
}

const adapter: MapAdapter = { name: 'OSM', MapView, MapMarker, MapPolyline, MapCircle, MapPolygon };
export default adapter;
