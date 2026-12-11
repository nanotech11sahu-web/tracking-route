export const USER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MANAGER'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const EMPLOYEE_ROLE = 'EMPLOYEE' as const;
export type Role = UserRole | typeof EMPLOYEE_ROLE;

export const EMPLOYEE_STATUSES = ['ACTIVE', 'SUSPENDED', 'EXITED'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export const USER_STATUSES = ['ACTIVE', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const SESSION_STATUSES = ['OPEN', 'CLOSED', 'AUTO_CLOSED', 'FORCE_CLOSED'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const PUNCH_OUT_REASONS = ['MANUAL', 'AUTO_SHIFT_END', 'FORCE', 'AUTO_STALE'] as const;
export type PunchOutReason = (typeof PUNCH_OUT_REASONS)[number];

export const LIVE_STATUSES = ['ON_DUTY_MOVING', 'ON_DUTY_STOPPED', 'OFFLINE', 'GPS_OFF', 'OFF_DUTY'] as const;
export type LiveStatus = (typeof LIVE_STATUSES)[number];

export const DEVICE_EVENT_TYPES = [
  'GPS_OFF', 'GPS_ON', 'PERMISSION_REVOKED', 'PERMISSION_RESTORED', 'MOCK_DETECTED', 'AIRPLANE_ON', 'AIRPLANE_OFF',
  'NETWORK_LOST', 'NETWORK_RESTORED', 'LOW_BATTERY', 'TIME_TAMPER', 'DEV_OPTIONS_ON', 'SERVICE_KILLED',
  'SERVICE_RESTARTED', 'REBOOT', 'SHUTDOWN', 'APP_UPDATED',
] as const;
export type DeviceEventType = (typeof DEVICE_EVENT_TYPES)[number];

export const ALERT_TYPES = [
  'NO_PUNCH_IN', 'NO_SIGNAL', 'GPS_OFF', 'MOCK_LOCATION', 'PERMISSION_REVOKED', 'TIME_TAMPER', 'IMPOSSIBLE_JUMP',
  'PUNCH_OUTSIDE_ZONE', 'LONG_STOP', 'LOW_BATTERY', 'AUTO_PUNCH_OUT', 'DEVICE_CHANGE_ATTEMPT', 'RISKY_DEVICE',
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const POINT_FLAGS = {
  MOCK: 1,
  LOW_ACCURACY: 2,
  JUMP: 4,
  TIME_TAMPER: 8,
  OFFLINE_SYNC: 16,
  OUT_OF_ORDER: 32,
} as const;
export type PointFlag = keyof typeof POINT_FLAGS;

export const POINT_REJECT_CODES = ['OUT_OF_SESSION', 'FUTURE_TIME', 'TOO_OLD', 'INVALID_COORD', 'VALIDATION_FAILED'] as const;
export type PointRejectCode = (typeof POINT_REJECT_CODES)[number];

export const SESSION_FLAGS = [
  'OFFLINE_PUNCH', 'ROOTED', 'EMULATOR', 'DEV_OPTIONS', 'OUTSIDE_ZONE', 'TIME_TAMPER', 'LOW_ACCURACY_PUNCH', 'NO_SELFIE',
] as const;
export type SessionFlag = (typeof SESSION_FLAGS)[number];

export const SUBJECT_TYPES = ['USER', 'EMPLOYEE'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export const VISIT_OUTCOMES = ['INTERESTED', 'NOT_INTERESTED', 'FOLLOW_UP', 'ORDER', 'OTHER'] as const;
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export const WS_EVENTS = ['employee.location', 'employee.status', 'session.updated', 'visit.updated', 'alert.created', 'alert.updated', 'export.ready'] as const;
export type WsEvent = (typeof WS_EVENTS)[number];

/** Why the employee went to the business (picked at visit check-in). */
export const VISIT_PURPOSES = ['NEW_LEAD', 'FOLLOW_UP', 'ORDER_COLLECTION', 'PAYMENT_COLLECTION', 'PRODUCT_DEMO', 'SERVICE_COMPLAINT', 'OTHER'] as const;
export type VisitPurpose = (typeof VISIT_PURPOSES)[number];
export const VISIT_PURPOSE_LABELS: Record<VisitPurpose, string> = {
  NEW_LEAD: 'New lead / introduction',
  FOLLOW_UP: 'Follow-up',
  ORDER_COLLECTION: 'Order collection',
  PAYMENT_COLLECTION: 'Payment collection',
  PRODUCT_DEMO: 'Product demo',
  SERVICE_COMPLAINT: 'Service / complaint',
  OTHER: 'Other',
};

/** How the visit went (picked at visit check-out). */
export const VISIT_RESULTS = ['INTERESTED', 'NOT_INTERESTED', 'OWNER_NOT_AVAILABLE', 'CALL_SCHEDULED', 'ORDER_RECEIVED', 'SHOP_CLOSED', 'OTHER'] as const;
export type VisitResult = (typeof VISIT_RESULTS)[number];
export const VISIT_RESULT_LABELS: Record<VisitResult, string> = {
  INTERESTED: 'Interested',
  NOT_INTERESTED: 'Not interested',
  OWNER_NOT_AVAILABLE: 'Owner not available',
  CALL_SCHEDULED: 'Call scheduled',
  ORDER_RECEIVED: 'Order received',
  SHOP_CLOSED: 'Shop closed',
  OTHER: 'Other',
};
/** These results need a follow-up date. */
export const FOLLOW_UP_REQUIRED_RESULTS: readonly VisitResult[] = ['INTERESTED', 'OWNER_NOT_AVAILABLE', 'CALL_SCHEDULED'];
/** These results need remarks. */
export const REMARKS_REQUIRED_RESULTS: readonly VisitResult[] = ['OTHER'];

export const BUSINESS_SOURCES = ['EXCEL', 'APP', 'DASHBOARD'] as const;
export type BusinessSource = (typeof BUSINESS_SOURCES)[number];
