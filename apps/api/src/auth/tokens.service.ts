import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import type { Role } from '@fieldtrack/shared';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';
import { AppError } from '../common/errors';
import { AUD_DASHBOARD, AUD_MOBILE, AUD_PLATFORM, AuthPrincipal, JwtClaims } from './auth.types';

const REFRESH_DAYS = 30;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

interface RefreshRow {
  id: number;
  company_id: number;
  subject_type: 'USER' | 'EMPLOYEE';
  subject_id: number;
  device_id: string | null;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresIn: number;
}

@Injectable()
export class TokensService {
  readonly employeeSecret: string;

  constructor(private readonly jwt: JwtService, private readonly db: DbService, @Inject(ENV) private readonly env: Env) {
    this.employeeSecret = env.JWT_EMPLOYEE_SECRET ?? sha256(env.JWT_SECRET + ':employee-tokens');
  }

  /** The platform super admin's tokens use their own key and audience, so they never pass as a company login or the reverse. */
  private get platformSecret() {
    return sha256(this.env.JWT_SECRET + ':platform-tokens');
  }

  issuePlatform(adminId: number): Promise<string> {
    return this.jwt.signAsync({ sub: String(adminId) }, { secret: this.platformSecret, audience: AUD_PLATFORM, expiresIn: '15m' });
  }

  async verifyPlatform(token: string): Promise<number> {
    try {
      const c = await this.jwt.verifyAsync<{ sub: string }>(token, { secret: this.platformSecret, audience: AUD_PLATFORM });
      return Number(c.sub);
    } catch {
      throw new AppError('UNAUTHENTICATED', 'Session expired, please log in again');
    }
  }

  private secretFor(kind: 'USER' | 'EMPLOYEE') {
    return kind === 'USER' ? this.env.JWT_SECRET : this.employeeSecret;
  }

  async issue(p: { kind: 'USER' | 'EMPLOYEE'; id: number; companyId: number; role: Role; name: string; deviceId?: string }, familyId?: string): Promise<IssuedTokens> {
    const claims: JwtClaims = { sub: String(p.id), cid: String(p.companyId), role: p.role, name: p.name, ...(p.deviceId ? { did: p.deviceId } : {}) };
    const accessToken = await this.jwt.signAsync(claims, {
      secret: this.secretFor(p.kind),
      audience: p.kind === 'USER' ? AUD_DASHBOARD : AUD_MOBILE,
      expiresIn: '15m',
    });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.db.exec(
      'INSERT INTO refresh_tokens (company_id, subject_type, subject_id, device_id, family_id, token_hash, expires_at) VALUES (?,?,?,?,?,?,?)',
      [p.companyId, p.kind, p.id, p.deviceId ?? null, familyId ?? randomBytes(16).toString('hex'), sha256(refreshToken), new Date(Date.now() + REFRESH_DAYS * 86400000)],
    );
    return { accessToken, refreshToken, accessExpiresIn: 900 };
  }

  async verifyAccess(token: string): Promise<AuthPrincipal> {
    for (const kind of ['USER', 'EMPLOYEE'] as const) {
      try {
        const c = await this.jwt.verifyAsync<JwtClaims>(token, { secret: this.secretFor(kind), audience: kind === 'USER' ? AUD_DASHBOARD : AUD_MOBILE });
        return { kind, id: Number(c.sub), companyId: Number(c.cid), role: c.role, name: c.name, ...(c.did ? { deviceId: c.did } : {}) };
      } catch {
        continue;
      }
    }
    throw new AppError('UNAUTHENTICATED', 'Session expired, please log in again');
  }

  /** `precheck` runs before the token is used up, so a refusal that may be lifted later leaves it usable. */
  async consumeRefresh(refreshToken: string, deviceId?: string, precheck?: (row: RefreshRow) => Promise<void>): Promise<RefreshRow> {
    const row = await this.db.one<RefreshRow>('SELECT * FROM refresh_tokens WHERE token_hash = ?', [sha256(refreshToken)]);
    if (!row) throw new AppError('UNAUTHENTICATED', 'Please log in again');
    if (row.revoked_at) {
      await this.revokeFamily(row.family_id);
      throw new AppError('TOKEN_REUSED', 'This login was used elsewhere. Please log in again.');
    }
    if (new Date(row.expires_at) < new Date()) throw new AppError('UNAUTHENTICATED', 'Please log in again');
    if (row.subject_type === 'EMPLOYEE' && deviceId && row.device_id && row.device_id !== deviceId) {
      await this.revokeFamily(row.family_id);
      throw new AppError('DEVICE_NOT_BOUND', 'This account is linked to another phone');
    }
    await precheck?.(row);
    const r = await this.db.exec('UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE id = ? AND revoked_at IS NULL', [row.id]);
    if (r.affectedRows !== 1) {
      await this.revokeFamily(row.family_id);
      throw new AppError('TOKEN_REUSED', 'This login was used elsewhere. Please log in again.');
    }
    return row;
  }

  async linkReplacement(oldId: number, newRefresh: string) {
    const n = await this.db.one<{ id: number }>('SELECT id FROM refresh_tokens WHERE token_hash = ?', [sha256(newRefresh)]);
    if (n) await this.db.exec('UPDATE refresh_tokens SET replaced_by = ? WHERE id = ?', [n.id, oldId]);
  }

  async revoke(refreshToken: string) {
    await this.db.exec('UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE token_hash = ? AND revoked_at IS NULL', [sha256(refreshToken)]);
  }

  async revokeFamily(familyId: string) {
    await this.db.exec('UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE family_id = ? AND revoked_at IS NULL', [familyId]);
  }

  async revokeSubject(companyId: number, kind: 'USER' | 'EMPLOYEE', id: number) {
    await this.db.exec('UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE company_id = ? AND subject_type = ? AND subject_id = ? AND revoked_at IS NULL', [companyId, kind, id]);
  }
}
