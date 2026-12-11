import type { ReactNode } from 'react';

export type LatLng = [number, number];

export interface MapHandle {
  fitBounds(points: LatLng[], padding?: number, maxZoom?: number): void;
  panTo(lat: number, lng: number, zoom?: number): void;
  setZoom(z: number): void;
  getZoom(): number;
}

export interface ViewState {
  zoom: number;
  bounds: { west: number; south: number; east: number; north: number };
}

export interface MapViewProps {
  center: LatLng;
  zoom: number;
  className?: string;
  children?: ReactNode;
  onClick?: (lat: number, lng: number) => void;
  onViewChange?: (v: ViewState) => void;
  onUserMove?: () => void;
}

export interface MarkerProps {
  position: LatLng;
  html: string;
  size?: number;
  tooltip?: string;
  /** A card that stays open on the map next to the marker (not on hover). */
  card?: ReactNode;
  /** Side of the marker the card opens on; vary it so nearby cards don't cover each other. */
  cardSide?: 'top' | 'right' | 'bottom' | 'left';
  onClick?: () => void;
  zIndex?: number;
  glide?: boolean;
  draggable?: boolean;
  onDragEnd?: (lat: number, lng: number) => void;
}

export interface PolylineProps {
  points: LatLng[];
  color: string;
  weight?: number;
  opacity?: number;
  dashed?: boolean;
  tooltip?: string;
  onHover?: (on: boolean) => void;
}

export interface CircleProps {
  center: LatLng;
  radiusM: number;
  color: string;
  fillOpacity?: number;
  dashed?: boolean;
  tooltip?: string;
}

export interface PolygonProps {
  ring: LatLng[];
  color: string;
  fillOpacity?: number;
  dashed?: boolean;
  tooltip?: string;
}

export interface MapAdapter {
  name: 'OSM' | 'GOOGLE';
  MapView: React.ForwardRefExoticComponent<MapViewProps & React.RefAttributes<MapHandle>>;
  MapMarker: React.FC<MarkerProps>;
  MapPolyline: React.FC<PolylineProps>;
  MapCircle: React.FC<CircleProps>;
  MapPolygon: React.FC<PolygonProps>;
}

export interface MapConfig {
  provider: 'OSM' | 'GOOGLE';
  tileUrl?: string;
  attribution?: string;
  apiKey?: string | null;
  mapId?: string | null;
}
