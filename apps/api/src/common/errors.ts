import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode, FieldError } from '@fieldtrack/shared';

const DEFAULT_STATUS: Partial<Record<ErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  INVALID_COORD: 400,
  INVALID_FILE: 400,
  INVALID_CREDENTIALS: 401,
  UNAUTHENTICATED: 401,
  TOKEN_REUSED: 401,
  FORBIDDEN: 403,
  DEVICE_NOT_BOUND: 403,
  MOCK_LOCATION: 403,
  FACE_CHECK_FAILED: 403,
  SIGNATURE_MISMATCH: 403,
  RISKY_DEVICE: 403,
  ACCOUNT_INACTIVE: 403,
  SUBSCRIPTION_EXPIRED: 402,
  COMPANY_PAUSED: 503,
  CONSENT_REQUIRED: 403,
  DIAG_DISABLED: 403,
  NOT_FOUND: 404,
  ALREADY_ON_DUTY: 409,
  SESSION_NOT_OPEN: 409,
  CONFLICT: 409,
  DUPLICATE: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  VISIT_OPEN: 409,
  BUSINESS_INACTIVE: 409,
  FILE_TOO_LARGE: 413,
  ACCOUNT_LOCKED: 423,
  APP_VERSION_UNSUPPORTED: 426,
  RATE_LIMITED: 429,
  STORAGE_UNAVAILABLE: 503,
  DB_NOT_READY: 503,
  INTERNAL: 500,
};

export class AppError extends HttpException {
  constructor(public readonly code: ErrorCode, message: string, status?: number, public readonly details?: FieldError[]) {
    super({ code, message, details }, status ?? DEFAULT_STATUS[code] ?? HttpStatus.BAD_REQUEST);
  }
}

export const notFound = (what: string) => new AppError('NOT_FOUND', what + ' not found');
export const validation = (field: string, message: string, code = 'invalid') =>
  new AppError('VALIDATION_FAILED', message, 400, [{ field, code, message }]);

export function isDupError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'ER_DUP_ENTRY';
}
