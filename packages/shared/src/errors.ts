export const ERROR_CODES = [
  'VALIDATION_FAILED', 'INVALID_CREDENTIALS', 'ACCOUNT_LOCKED', 'ACCOUNT_INACTIVE', 'SUBSCRIPTION_EXPIRED', 'COMPANY_PAUSED', 'DEVICE_NOT_BOUND', 'SESSION_NOT_OPEN',
  'ALREADY_ON_DUTY', 'MOCK_LOCATION', 'APP_VERSION_UNSUPPORTED', 'STORAGE_UNAVAILABLE', 'RATE_LIMITED', 'FORBIDDEN',
  'NOT_FOUND', 'UNAUTHENTICATED', 'TOKEN_REUSED', 'CONFLICT', 'DUPLICATE', 'FACE_CHECK_FAILED', 'SIGNATURE_MISMATCH',
  'RISKY_DEVICE', 'INVALID_COORD', 'INVALID_FILE', 'FILE_TOO_LARGE', 'CONSENT_REQUIRED', 'DB_NOT_READY', 'DIAG_DISABLED',
  'IDEMPOTENCY_IN_PROGRESS', 'VISIT_OPEN', 'BUSINESS_INACTIVE', 'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface FieldError {
  field: string;
  code: string;
  message: string;
}

export interface ErrorEnvelope {
  success: false;
  error: { code: ErrorCode; message: string; details?: FieldError[] };
}

export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: { nextCursor?: string | null; [k: string]: unknown };
}
