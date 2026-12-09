import { useQuery } from '@tanstack/react-query';
import Supercluster from 'supercluster';
import { createContext, forwardRef, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { Skeleton } from '@/components/ui';
import type { CircleProps, LatLng, MapAdapter, MapConfig, MapHandle, MapViewProps, MarkerProps, PolygonProps, PolylineProps, ViewState } from './types';

export type { LatLng, MapHandle, ViewState } from './types';

const Ctx = createContext<MapAdapter | null>(null);

async function loadAdapter(c: MapConfig): Promise<MapAdapter> {
  if (c.provider === 'GOOGLE' && c.apiKey) {
    const m = await import('./google');
    m.configure(c);
    return m.default;
  }
  const m = await import('./leaflet');
  m.configure(c);
  return m.default;
}

export function MapsProvider({ children }: { children: ReactNode }) {
  const cfg = useQuery({ queryKey: ['map-config'], queryFn: () => api.get<MapConfig>('/admin/settings/map'), staleTime: 300000 });
  const [adapter, setAdapter] = useState<MapAdapter | null>(null);
  useEffect(() => {
    if (cfg.data) void loadAdapter(cfg.data).then(setAdapter);
    else if (cfg.isError) void loadAdapter({ provider: 'OSM' }).then(setAdapter);
  }, [cfg.data, cfg.isError]);
  return <Ctx.Provider value={adapter}>{children}</Ctx.Provider>;
}

const useAdapter = () => useContext(Ctx);

export const MapView = forwardRef<MapHandle, MapViewProps>((p, ref) => {
  const a = useAdapter();
  if (!a) return <Skeleton className={p.className} />;
  return <a.MapView ref={ref} {...p} />;
});
export const MapMarker = (p: MarkerProps) => {
  const a = useAdapter();
  return a ? <a.MapMarker {...p} /> : null;
};
export const MapPolyline = (p: PolylineProps) => {
  const a = useAdapter();
  return a ? <a.MapPolyline {...p} /> : null;
};
export const MapCircle = (p: CircleProps) => {
  const a = useAdapter();
  return a ? <a.MapCircle {...p} /> : null;
};
export const MapPolygon = (p: PolygonProps) => {
  const a = useAdapter();
  return a ? <a.MapPolygon {...p} /> : null;
};

export interface ClusterItem {
  id: string;
  lat: number;
  lng: number;
  html: string;
  tooltip?: string;
  zIndex?: number;
}

export function MarkerCluster({ items, view, threshold = 50, onClick, onClusterClick }: { items: ClusterItem[]; view: ViewState | null; threshold?: number; onClick: (id: string) => void; onClusterClick: (lat: number, lng: number, zoom: number) => void }) {
  const index = useMemo(() => {
    const sc = new Supercluster<{ id: string }>({ radius: 60, maxZoom: 16 });
    sc.load(items.map((i) => ({ type: 'Feature', properties: { id: i.id }, geometry: { type: 'Point', coordinates: [i.lng, i.lat] } })));
    return sc;
  }, [items.map((i) => i.id).join(), items.length > threshold]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  if (items.length <= threshold || !view) {
    return (
      <>
        {items.map((i) => (
          <MapMarker key={i.id} position={[i.lat, i.lng]} html={i.html} tooltip={i.tooltip} zIndex={i.zIndex} onClick={() => onClick(i.id)} />
        ))}
      </>
    );
  }
  const clusters = index.getClusters([view.bounds.west, view.bounds.south, view.bounds.east, view.bounds.north], Math.round(view.zoom));
  return (
    <>
      {clusters.map((c) => {
        const [lng, lat] = c.geometry.coordinates;
        const props = c.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; id?: string };
        if (props.cluster) {
          return (
            <MapMarker
              key={'c' + props.cluster_id}
              position={[lat, lng]}
              size={44}
              glide={false}
              html={`<div class="ft-cluster" role="button" aria-label="${props.point_count} employees">${props.point_count}</div>`}
              onClick={() => onClusterClick(lat, lng, index.getClusterExpansionZoom(props.cluster_id as number))}
            />
          );
        }
        const i = byId.get(props.id as string);
        if (!i) return null;
        return <MapMarker key={i.id} position={[i.lat, i.lng]} html={i.html} tooltip={i.tooltip} zIndex={i.zIndex} onClick={() => onClick(i.id)} />;
      })}
    </>
  );
}

export function boundsOf(points: LatLng[]) {
  return points.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
}
