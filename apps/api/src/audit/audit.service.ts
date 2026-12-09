import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { DbService } from '../db/db.service';

export interface AuditEntry {
  companyId: number | null;
  actorType: 'USER' | 'EMPLOYEE' | 'SYSTEM' | 'ANONYMOUS';
  actorId: number | null;
  action: string;
  entity?: string;
  entityId?: string | number | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

const REDACT = /password|hash|secret|token/i;
function redact(v: unknown): unknown {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(redact);
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, REDACT.test(k) ? '[redacted]' : redact(x)]));
}

@Injectable()
export class AuditService {
  private readonly log = new Logger('Audit');

  constructor(private readonly db: DbService) {}

  async record(e: AuditEntry): Promise<void> {
    try {
      await this.db.exec(
        'INSERT INTO audit_logs (company_id, actor_type, actor_id, action, entity, entity_id, `before`, `after`, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [
          e.companyId, e.actorType, e.actorId, e.action, e.entity ?? null, e.entityId === undefined || e.entityId === null ? null : String(e.entityId),
          e.before === undefined ? null : JSON.stringify(redact(e.before)), e.after === undefined ? null : JSON.stringify(redact(e.after)),
          e.ip ?? null, e.userAgent ?? null,
        ],
      );
    } catch (err) {
      this.log.error('Audit write failed: ' + (err as Error).message);
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
