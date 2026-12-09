import { Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service';

export interface EmployeeRef {
  id: number;
  companyId: number;
  managerId: number | null;
  name: string;
  code: string;
  team: string | null;
  status: string;
}

@Injectable()
export class DirectoryService {
  private cache = new Map<number, EmployeeRef>();
  private loadedAt = 0;

  constructor(private readonly db: DbService) {}

  invalidate() {
    this.loadedAt = 0;
  }

  private async load() {
    if (Date.now() - this.loadedAt < 60000 && this.cache.size) return;
    const rows = await this.db.q<{ id: number; company_id: number; manager_id: number | null; name: string; employee_code: string; team: string | null; status: string }>(
      'SELECT id, company_id, manager_id, name, employee_code, team, status FROM employees WHERE deleted_at IS NULL',
    );
    this.cache = new Map(rows.map((r) => [Number(r.id), { id: Number(r.id), companyId: Number(r.company_id), managerId: r.manager_id === null ? null : Number(r.manager_id), name: r.name, code: r.employee_code, team: r.team, status: r.status }]));
    this.loadedAt = Date.now();
  }

  async get(employeeId: number): Promise<EmployeeRef | null> {
    await this.load();
    let e = this.cache.get(employeeId);
    if (!e) {
      this.loadedAt = 0;
      await this.load();
      e = this.cache.get(employeeId);
    }
    return e ?? null;
  }

  getCached(employeeId: number): EmployeeRef | undefined {
    return this.cache.get(employeeId);
  }

  async ensureLoaded() {
    await this.load();
  }
}
