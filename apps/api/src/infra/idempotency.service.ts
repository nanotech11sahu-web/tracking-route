import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, from, of } from 'rxjs';
import { mergeMap, tap } from 'rxjs/operators';
import { DbService } from '../db/db.service';
import { AppError } from '../common/errors';
import type { AuthedRequest } from '../auth/auth.types';
import { RedisService } from './redis.service';

const TTL_SEC = 24 * 3600;
const PENDING = '__pending__';

@Injectable()
export class IdempotencyService {
  constructor(private readonly db: DbService, private readonly redis: RedisService) {}

  private key(companyId: number, scope: string, key: string) {
    return `${scope}:${key}`.slice(0, 190);
  }

  async claim(companyId: number, scope: string, key: string): Promise<{ replay: unknown } | null> {
    const k = this.key(companyId, scope, key);
    const r = this.redis.available;
    if (r) {
      try {
        const rk = `ft:idem:${companyId}:${k}`;
        const ok = await r.set(rk, PENDING, 'EX', TTL_SEC, 'NX');
        if (ok) return null;
        const v = await r.get(rk);
        if (!v || v === PENDING) throw new AppError('IDEMPOTENCY_IN_PROGRESS', 'The same request is still being processed');
        return { replay: JSON.parse(v) };
      } catch (e) {
        if (e instanceof AppError) throw e;
      }
    }
    await this.db.exec('DELETE FROM idempotency_keys WHERE company_id = ? AND idem_key = ? AND expires_at < NOW(3)', [companyId, k]);
    const res = await this.db.exec('INSERT IGNORE INTO idempotency_keys (company_id, idem_key, expires_at) VALUES (?,?,?)', [companyId, k, new Date(Date.now() + TTL_SEC * 1000)]);
    if (res.affectedRows === 1) return null;
    const row = await this.db.one<{ response: string | null }>('SELECT response FROM idempotency_keys WHERE company_id = ? AND idem_key = ?', [companyId, k]);
    if (!row?.response) throw new AppError('IDEMPOTENCY_IN_PROGRESS', 'The same request is still being processed');
    return { replay: JSON.parse(row.response) };
  }

  async complete(companyId: number, scope: string, key: string, response: unknown) {
    const k = this.key(companyId, scope, key);
    const json = JSON.stringify(response ?? null);
    const r = this.redis.available;
    if (r) {
      try {
        await r.set(`ft:idem:${companyId}:${k}`, json, 'EX', TTL_SEC);
        return;
      } catch {
        /* database below */
      }
    }
    await this.db.exec('UPDATE idempotency_keys SET response = ? WHERE company_id = ? AND idem_key = ?', [json, companyId, k]);
  }

  async release(companyId: number, scope: string, key: string) {
    const k = this.key(companyId, scope, key);
    const r = this.redis.available;
    if (r) await r.del(`ft:idem:${companyId}:${k}`).catch(() => undefined);
    await this.db.exec('DELETE FROM idempotency_keys WHERE company_id = ? AND idem_key = ?', [companyId, k]).catch(() => undefined);
  }

  async purgeExpired(): Promise<number> {
    return (await this.db.exec('DELETE FROM idempotency_keys WHERE expires_at < NOW(3)')).affectedRows;
  }
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly idem: IdempotencyService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const raw = req.headers['x-idempotency-key'];
    const key = Array.isArray(raw) ? raw[0] : raw;
    if (!key || req.method !== 'POST' || !req.auth) return next.handle();
    if (key.length > 120) throw new AppError('VALIDATION_FAILED', 'X-Idempotency-Key is too long');
    const companyId = req.auth.companyId;
    const scope = `${req.auth.kind}:${req.auth.id}:${req.route?.path ?? req.path}`;
    return from(this.idem.claim(companyId, scope, key)).pipe(
      mergeMap((claim) => {
        if (claim) return of(claim.replay);
        return next.handle().pipe(
          tap({
            next: (data) => void this.idem.complete(companyId, scope, key, data),
            error: () => void this.idem.release(companyId, scope, key),
          }),
        );
      }),
    );
  }
}
