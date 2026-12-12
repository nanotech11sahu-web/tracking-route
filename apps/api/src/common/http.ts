import { ArgumentsHost, CallHandler, Catch, ExceptionFilter, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor, StreamableFile } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import type { FieldError } from '@fieldtrack/shared';

export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
  /** Set when the list was requested with ?page=: total matching rows and the page returned. */
  total?: number;
  page?: number;
}

export class Envelope<T> {
  constructor(public readonly data: T, public readonly meta?: Record<string, unknown>) {}
}

export const paged = <T>(p: Paged<T>) => new Envelope(p.items, { nextCursor: p.nextCursor, ...(p.total !== undefined ? { total: p.total } : {}), ...(p.page !== undefined ? { page: p.page } : {}) });

@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data: unknown) => {
        if (data instanceof StreamableFile) return data;
        if (data instanceof Envelope) return { success: true, data: data.data, ...(data.meta ? { meta: data.meta } : {}) };
        return { success: true, data: data ?? null };
      }),
    );
  }
}

interface ErrBody {
  code?: string;
  message?: string | string[];
  details?: FieldError[];
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(e: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    if (e instanceof ThrottlerException) {
      return res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' } });
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const raw = e.getResponse();
      const body: ErrBody = typeof raw === 'string' ? { message: raw } : (raw as ErrBody);
      const health = raw as { status?: string; details?: Record<string, { status: string; message?: string }> };
      if (status === 503 && health.status === 'error' && health.details && !Array.isArray(health.details)) {
        const details = Object.entries(health.details).map(([field, v]) => ({ field, code: v.status, message: v.message ?? v.status }));
        const down = details.filter((d) => d.code !== 'up');
        return res.status(503).json({ success: false, error: { code: 'DB_NOT_READY', message: 'Not ready: ' + down.map((d) => `${d.field}: ${d.message}`).join('; '), details } });
      }
      const code = body.code ?? (status === 503 ? 'DB_NOT_READY' : status === 404 ? 'NOT_FOUND' : status === 413 ? 'FILE_TOO_LARGE' : status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : status === 429 ? 'RATE_LIMITED' : 'VALIDATION_FAILED');
      const message = Array.isArray(body.message) ? body.message.join('; ') : body.message ?? e.message;
      return res.status(status).json({ success: false, error: { code, message, ...(body.details ? { details: body.details } : {}) } });
    }
    const err = e as { type?: string; status?: number; message?: string };
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      return res.status(413).json({ success: false, error: { code: 'FILE_TOO_LARGE', message: 'Request body is too large' } });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_FAILED', message: 'Request body is not valid JSON' } });
    }
    this.log.error({ err: e, path: req?.url }, 'Unhandled error');
    res.status(500).json({ success: false, error: { code: 'INTERNAL', message: 'Something went wrong on the server' } });
  }
}
