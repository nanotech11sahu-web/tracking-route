export type LiveStatus = 'ON_DUTY_MOVING' | 'ON_DUTY_STOPPED' | 'OFFLINE' | 'GPS_OFF' | 'OFF_DUTY';
export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER';

export interface Me { id: string; name: string; email: string; role: Role; companyId: string }

export interface LiveEmployee {
  employeeId: string; employeeCode: string; name: string; team: string | null; phone: string; managerId: string | null; deviceBound: boolean;
  sessionId: string | null; status: LiveStatus; since: string | null; lat: number | null; lng: number | null; accuracyM: number | null;
  speedMps: number | null; bearing: number | null; batteryPct: number | null; isMock: boolean; lastPointAt: string | null;
  lastHeartbeatAt: string | null; lastEvent: string | null; todayDistanceM: number;
  currentVisit?: { id: string; businessName: string; since: string } | null;
}

export interface Summary {
  date: string; employees: number; onDuty: number; moving: number; stopped: number; offline: number; gpsOff: number; offDuty: number;
  presentToday: number; totalDistanceM: number; estimatedDistanceM: number; visits: number; openAlerts: number; liveMode: string; socketConnections: number;
}

export interface Alert {
  id: string; employeeId: string; employeeName: string | null; employeeCode: string | null; sessionId: string | null; type: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string; data: Record<string, unknown>; status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  acknowledgedAt: string | null; resolvedAt: string | null; resolutionNote: string | null; createdAt: string;
}

export interface Employee {
  id: string; employeeCode: string; name: string; phone: string; email: string | null; managerId: string | null; managerName: string | null;
  team: string | null; photoId: string | null; shiftStart: string | null; shiftEnd: string | null; workDays: string; status: 'ACTIVE' | 'SUSPENDED' | 'EXITED';
  lastLoginAt: string | null; createdAt: string;
  device: { deviceId: string; manufacturer: string | null; model: string | null; appVersion: string | null; boundAt: string | null; lastSeenAt: string | null } | null;
}

export interface Risk { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH'; reasons: string[] }

export interface Session {
  id: string; employeeId: string; employeeName?: string; employeeCode?: string; status: string; punchInAt: string; punchInLat: number; punchInLng: number;
  punchInFlags: string[]; offlinePunchIn: boolean; punchOutAt: string | null; punchOutLat: number | null; punchOutLng: number | null; punchOutReason: string | null;
  totalDistanceM: number; estimatedDistanceM: number; movingTimeS: number; stoppedTimeS: number; pointCount: number; gapCount: number; flags: string[];
  lastPointAt: string | null; risk: Risk; punchInSelfieKey?: string | null; punchOutSelfieKey?: string | null;
  device?: { manufacturer: string | null; model: string | null; appVersion: string | null } | null;
}

export interface RouteSegment { seq: number; kind: 'TRACK' | 'GAP'; estimated: boolean; startedAt: string; endedAt: string; distanceM: number; durationS: number; polyline: string }
export interface Route { sessionId: string; start: { lat: number; lng: number; at: string }; end: { lat: number; lng: number; at: string } | null; segments: RouteSegment[]; flaggedPoints: Array<{ id: string; lat: number; lng: number; at: string; flags: number }>; totalDistanceM: number; estimatedDistanceM: number }
export interface RawPoint { id: string; lat: number; lng: number; accuracyM: number | null; speedMps: number | null; bearing: number | null; recordedAt: string; flags: number; usedForDistance: boolean; batteryPct: number | null }

export interface TimelineItem { kind: 'PUNCH_IN' | 'PUNCH_OUT' | 'STOP' | 'VISIT' | 'GAP' | 'EVENT'; at: string; endAt?: string | null; data: Record<string, unknown> }

export interface Visit {
  id: string; sessionId: string; employeeId: string; employeeName: string | null; employeeCode: string | null; clientId: string | null; clientName: string | null;
  businessId: string | null; businessName: string | null; businessContact: string | null; businessMobile: string | null; businessAddress: string | null;
  purpose: string | null; result: string | null; remarks: string | null; followUpDate: string | null; checkInAddress: string | null; checkOutAddress: string | null;
  checkOutLat: number | null; checkOutLng: number | null; open: boolean; clientVisitId: string;
  clientLat: number | null; clientLng: number | null; clientRadiusM: number | null; clientVerified: boolean | null; checkInAt: string; checkInLat: number; checkInLng: number;
  checkInDistanceFromClientM: number | null; checkOutAt: string | null; durationS: number | null; outcome: string | null; note: string | null; photoKeys: string[]; flags: string[];
}

export interface Business {
  id: string; name: string; contactName: string | null; mobile: string | null; address: string | null; city: string | null; pincode: string | null; category: string | null;
  source: 'EXCEL' | 'APP' | 'DASHBOARD'; isActive: boolean; createdByEmployeeId: string | null; createdByName: string | null; visitCount: number; lastVisitAt: string | null; createdAt: string;
}

export interface Client { id: string; name: string; phone: string | null; type: string | null; address: string | null; lat: number; lng: number; radiusM: number; verified: boolean; createdByName: string | null; visitCount: number; lastVisitAt: string | null }

export interface Geofence { id: string; name: string; type: 'OFFICE' | 'ZONE' | 'RESTRICTED'; shapeType: 'POLYGON' | 'CIRCLE'; geometry: { lat?: number; lng?: number; radiusM?: number; coordinates?: number[][][] }; active: boolean }

export interface User { id: string; name: string; email: string; role: Role; status: 'ACTIVE' | 'DISABLED'; mfaEnabled: boolean; lastLoginAt: string | null }

export interface Paged<T> { items: T[]; nextCursor: string | null; total?: number }
