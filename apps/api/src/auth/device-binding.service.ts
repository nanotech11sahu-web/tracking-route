import { Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service';

interface Binding {
  deviceId: string | null;
  status: string;
  at: number;
}

@Injectable()
export class DeviceBindingService {
  private readonly cache = new Map<number, Binding>();

  constructor(private readonly db: DbService) {}

  async binding(employeeId: number): Promise<Binding> {
    const hit = this.cache.get(employeeId);
    if (hit && Date.now() - hit.at < 30000) return hit;
    const row = await this.db.one<{ status: string; device_id: string | null }>(
      'SELECT e.status, d.device_id FROM employees e LEFT JOIN devices d ON d.employee_id = e.id AND d.is_active = 1 WHERE e.id = ? AND e.deleted_at IS NULL',
      [employeeId],
    );
    const b: Binding = { deviceId: row?.device_id ?? null, status: row?.status ?? 'EXITED', at: Date.now() };
    this.cache.set(employeeId, b);
    return b;
  }

  invalidate(employeeId: number) {
    this.cache.delete(employeeId);
  }
}
