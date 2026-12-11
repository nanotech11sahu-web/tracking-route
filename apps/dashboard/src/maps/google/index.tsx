import { AdvancedMarker, APIProvider, InfoWindow, Map, useMap } from '@vis.gl/react-google-maps';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { glide } from '../glide';
import type { CircleProps, LatLng, MapAdapter, MapConfig, MapHandle, MapViewProps, MarkerProps, PolygonProps, PolylineProps } from '../types';

let config: MapConfig = { provider: 'GOOGLE' };
export const configure = (c: MapConfig) => (config = c);

function Bridge({ handle, onViewChange }: { handle: React.Ref<MapHandle>; onViewChange?: MapViewProps['onViewChange'] }) {
  const map = useMap();
  useImperativeHandle(handle, () => ({
    fitBounds: (pts, padding = 60) => {
      if (!map || !pts.length) return;
      const b = new google.maps.LatLngBounds();
      pts.forEach(([lat, lng]) => b.extend({ lat, lng }));
      map.fitBounds(b, padding);
    },
    panTo: (lat, lng, zoom) => {
      map?.panTo({ lat, lng });
      if (zoom) map?.setZoom(zoom);
    },
    setZoom: (z) => map?.setZoom(z),
    getZoom: () => map?.getZoom() ?? 12,
  }));
  useEffect(() => {
    if (!map) return;
    const l = map.addListener('idle', () => {
      const b = map.getBounds();
      if (b) onViewChange?.({ zoom: map.getZoom() ?? 12, bounds: { west: b.getSouthWest().lng(), south: b.getSouthWest().lat(), east: b.getNorthEast().lng(), north: b.getNorthEast().lat() } });
    });
    return () => l.remove();
  }, [map]);
  return null;
}

const MapView = forwardRef<MapHandle, MapViewProps>(({ center, zoom, className, children, onClick, onViewChange, onUserMove }, ref) => (
  <APIProvider apiKey={config.apiKey ?? ''}>
    <div className={className}>
      <Map
        defaultCenter={{ lat: center[0], lng: center[1] }}
        defaultZoom={zoom}
        mapId={config.mapId ?? 'DEMO_MAP_ID'}
        disableDefaultUI
        gestureHandling="greedy"
        onClick={(e) => e.detail.latLng && onClick?.(e.detail.latLng.lat, e.detail.latLng.lng)}
        onDragstart={() => onUserMove?.()}
        style={{ width: '100%', height: '100%' }}
      >
        <Bridge handle={ref} onViewChange={onViewChange} />
        {children}
      </Map>
    </div>
  </APIProvider>
));

function MapMarker({ position, html, tooltip, card, cardSide: _side, onClick, zIndex, glide: shouldGlide = true, draggable, onDragEnd }: MarkerProps) {
  const [pos, setPos] = useState<LatLng>(position);
  const last = useRef<LatLng>(position);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    const from = last.current;
    last.current = position;
    if (!shouldGlide) return void setPos(position);
    return glide(from, position, setPos);
  }, [position[0], position[1]]);
  return (
    <>
      <AdvancedMarker
        position={{ lat: pos[0], lng: pos[1] }}
        zIndex={zIndex}
        onClick={onClick}
        draggable={draggable}
        onDragEnd={(e) => e.latLng && onDragEnd?.(e.latLng.lat(), e.latLng.lng())}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </AdvancedMarker>
      {card && (
        <InfoWindow position={{ lat: pos[0], lng: pos[1] }} headerDisabled disableAutoPan pixelOffset={[0, -24]}>
          {card}
        </InfoWindow>
      )}
      {!card && tooltip && hover && (
        <InfoWindow position={{ lat: pos[0], lng: pos[1] }} headerDisabled pixelOffset={[0, -24]}>
          {tooltip}
        </InfoWindow>
      )}
    </>
  );
}

function useOverlay<T extends google.maps.MVCObject & { setMap(m: google.maps.Map | null): void }>(make: () => T, deps: unknown[]) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const o = make();
    o.setMap(map);
    return () => o.setMap(null);
  }, [map, ...deps]);
}

function MapPolyline({ points, color, weight = 5, opacity = 0.9, dashed }: PolylineProps) {
  useOverlay(
    () =>
      new google.maps.Polyline({
        path: points.map(([lat, lng]) => ({ lat, lng })),
        strokeColor: color,
        strokeOpacity: dashed ? 0 : opacity,
        strokeWeight: weight,
        icons: dashed ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: opacity, strokeColor: color, scale: 3 }, offset: '0', repeat: '14px' }] : undefined,
      }),
    [JSON.stringify(points), color, weight, dashed],
  );
  return null;
}

function MapCircle({ center, radiusM, color, fillOpacity = 0.12 }: CircleProps) {
  useOverlay(() => new google.maps.Circle({ center: { lat: center[0], lng: center[1] }, radius: radiusM, strokeColor: color, strokeWeight: 2, fillColor: color, fillOpacity }), [center[0], center[1], radiusM, color]);
  return null;
}

function MapPolygon({ ring, color, fillOpacity = 0.12 }: PolygonProps) {
  useOverlay(() => new google.maps.Polygon({ paths: ring.map(([lat, lng]) => ({ lat, lng })), strokeColor: color, strokeWeight: 2, fillColor: color, fillOpacity }), [JSON.stringify(ring), color]);
  return null;
}

const adapter: MapAdapter = { name: 'GOOGLE', MapView, MapMarker, MapPolyline, MapCircle, MapPolygon };
export default adapter;
