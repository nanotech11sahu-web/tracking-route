import { Logger } from '@nestjs/common';
import { DEFAULT_SETTINGS, passwordProblems } from '@fieldtrack/shared';
import type { Env } from '../config/env';
import { ScryptHasher } from '../auth/password.hasher';
import type { DbService } from './db.service';

export class Seeder {
  private readonly log = new Logger('Seed');
  private readonly hasher = new ScryptHasher();

  constructor(private readonly db: DbService, private readonly env: Env) {}

  async run() {
    let company = await this.db.one<{ id: number }>('SELECT id FROM companies ORDER BY id LIMIT 1');
    if (!company) {
      const r = await this.db.exec('INSERT INTO companies (name, settings) VALUES (?, ?)', [this.env.COMPANY_NAME, JSON.stringify({})]);
      company = { id: r.insertId };
      for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        await this.db.exec('INSERT IGNORE INTO settings (company_id, `key`, value) VALUES (?, ?, ?)', [company.id, key, JSON.stringify(value)]);
      }
      this.log.log('Created company ' + this.env.COMPANY_NAME);
    }
    const admin = await this.db.one('SELECT id FROM users WHERE company_id = ? LIMIT 1', [company.id]);
    if (!admin) {
      await this.db.exec("INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?, 'Administrator', ?, ?, 'SUPER_ADMIN')", [
        company.id,
        this.env.ADMIN_EMAIL.toLowerCase(),
        await this.hasher.hash(this.env.ADMIN_PASSWORD),
      ]);
      this.log.log('Created super admin ' + this.env.ADMIN_EMAIL);
    }
    if (this.env.SEED_DEMO) await this.seedDemo(company.id);
    await this.platformAdmin();
  }

  private async platformAdmin() {
    const email = this.env.PLATFORM_ADMIN_EMAIL.trim().toLowerCase();
    const password = this.env.PLATFORM_ADMIN_PASSWORD;
    if (await this.db.one('SELECT id FROM platform_admins LIMIT 1')) return;
    if (!email || !password) return this.log.warn('No super admin yet: set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD and restart');
    const weak = password.length < 10 ? 'Use at least 10 characters' : passwordProblems(password, [email.split('@')[0]]);
    if (weak) return this.log.warn('Super admin not created, PLATFORM_ADMIN_PASSWORD is too weak: ' + weak);
    await this.db.exec('INSERT IGNORE INTO platform_admins (email, password_hash) VALUES (?, ?)', [email, await this.hasher.hash(password)]);
    this.log.log('Created the platform super admin');
  }

  private async seedDemo(companyId: number) {
    const any = await this.db.one('SELECT id FROM employees WHERE company_id = ? LIMIT 1', [companyId]);
    if (any) return;
    const pw = await this.hasher.hash('test1234');
    const mgr = await this.db.exec("INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?, 'Meera Manager', 'manager@fieldtrack.local', ?, 'MANAGER')", [companyId, pw]);
    const demo: Array<[string, string, string, string]> = [
      ['E001', 'Ravi Verma', '9876500001', 'North'],
      ['E002', 'Sunita Patel', '9876500002', 'North'],
      ['E003', 'Imran Khan', '9876500003', 'South'],
      ['E004', 'Priya Nair', '9876500004', 'South'],
      ['E005', 'Arjun Singh', '9876500005', 'North'],
    ];
    for (const [code, name, phone, team] of demo) {
      await this.db.exec(
        "INSERT INTO employees (company_id, employee_code, name, phone, password_hash, manager_id, team, shift_start, shift_end) VALUES (?, ?, ?, ?, ?, ?, ?, '09:30', '18:30')",
        [companyId, code, name, phone, pw, team === 'North' ? mgr.insertId : null, team],
      );
    }
    const clients: Array<[string, number, number]> = [
      ['Sharma Traders', 28.6315, 77.2167],
      ['Gupta Medicals', 28.6448, 77.2167],
      ['Kapoor Electronics', 28.6129, 77.2295],
    ];
    for (const [name, lat, lng] of clients) {
      await this.db.exec('INSERT INTO clients (company_id, name, lat, lng, radius_m, verified) VALUES (?, ?, ?, ?, 100, 1)', [companyId, name, lat, lng]);
    }
    await this.db.exec("INSERT INTO geofences (company_id, name, type, shape_type, geometry) VALUES (?, 'Head office', 'OFFICE', 'CIRCLE', ?)", [
      companyId,
      JSON.stringify({ lat: 28.6304, lng: 77.2177, radiusM: 300 }),
    ]);
    for (const [key, value] of Object.entries({ selfieRequiredOnPunchIn: false, noSignalMinutes: 3 })) {
      await this.db.exec('INSERT INTO settings (company_id, `key`, value) VALUES (?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [companyId, key, JSON.stringify(value)]);
    }
    this.log.log('Seeded demo data: manager@fieldtrack.local, employees E001-E005 (password test1234)');
  }
}
