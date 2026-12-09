import { Injectable } from '@nestjs/common';
import { CompanySettings, DEFAULT_SETTINGS, MOBILE_CONFIG_KEYS, settingsSchema } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError } from '../common/errors';

@Injectable()
export class SettingsService {
  private readonly cache = new Map<number, { at: number; value: CompanySettings }>();

  constructor(private readonly db: DbService) {}

  async get(companyId: number): Promise<CompanySettings> {
    const hit = this.cache.get(companyId);
    if (hit && Date.now() - hit.at < 30000) return hit.value;
    const rows = await this.db.q<{ key: string; value: string }>('SELECT `key`, CAST(value AS CHAR) AS value FROM settings WHERE company_id = ?', [companyId]);
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    const shape = settingsSchema.shape as Record<string, { safeParse(v: unknown): { success: boolean } }>;
    for (const r of rows) {
      if (!(r.key in DEFAULT_SETTINGS)) continue;
      const v = safeParse(r.value);
      if (shape[r.key].safeParse(v).success) merged[r.key] = v;
    }
    const value = merged as CompanySettings;
    this.cache.set(companyId, { at: Date.now(), value });
    return value;
  }

  async update(companyId: number, patch: Record<string, unknown>): Promise<{ before: CompanySettings; after: CompanySettings }> {
    const r = settingsSchema.partial().strict().safeParse(patch);
    if (!r.success) {
      const details = r.error.issues.map((i) => ({ field: i.path.join('.') || 'settings', code: i.code, message: i.message }));
      throw new AppError('VALIDATION_FAILED', details.map((d) => `${d.field}: ${d.message}`).join('; '), 400, details);
    }
    const before = await this.get(companyId);
    const after = { ...before, ...r.data };
    const full = settingsSchema.safeParse(after);
    if (!full.success) throw new AppError('VALIDATION_FAILED', full.error.issues[0].message);
    if (after.shiftEnd <= after.shiftStart) throw new AppError('VALIDATION_FAILED', 'Shift end must be after shift start', 400, [{ field: 'shiftEnd', code: 'range', message: 'Must be after shiftStart' }]);
    for (const [key, value] of Object.entries(r.data)) {
      await this.db.exec('INSERT INTO settings (company_id, `key`, value) VALUES (?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [companyId, key, JSON.stringify(value)]);
    }
    this.cache.delete(companyId);
    return { before, after: await this.get(companyId) };
  }

  async mobileConfig(companyId: number) {
    const s = await this.get(companyId);
    return Object.fromEntries(MOBILE_CONFIG_KEYS.map((k) => [k, s[k]]));
  }
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
