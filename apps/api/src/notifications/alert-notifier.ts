import { Body, Controller, Get, Inject, Injectable, Logger, Module, OnModuleInit, Put } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';
import { AlertsService } from '../alerts/alerts.service';
import { Auth, Dashboard } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { parseJson } from '../common/ids';

export interface AlertMessage {
  companyId: number;
  employeeId: number;
  type: string;
  severity: string;
  message: string;
  employeeName: string;
}

export interface NotificationChannel {
  readonly name: string;
  readonly enabled: boolean;
  send(to: { email: string; name: string }, alert: AlertMessage): Promise<void>;
}

export class EmailChannel implements NotificationChannel {
  readonly name = 'email';
  readonly enabled: boolean;
  private transport: { sendMail(o: Record<string, unknown>): Promise<unknown> } | null = null;

  constructor(private readonly smtpUrl: string, private readonly from: string) {
    this.enabled = !!smtpUrl;
  }

  async send(to: { email: string; name: string }, a: AlertMessage) {
    if (!this.enabled) return;
    if (!this.transport) {
      const nodemailer = await import('nodemailer');
      this.transport = nodemailer.createTransport(this.smtpUrl);
    }
    const transport = this.transport;
    await transport.sendMail({
      from: this.from,
      to: `${to.name} <${to.email}>`,
      subject: `[${a.severity}] ${a.employeeName}: ${a.type.replace(/_/g, ' ').toLowerCase()}`,
      text: `${a.message}\n\nOpen the PMC SMART TRACK dashboard to review this alert.`,
    });
  }
}

export interface NotifyPrefs {
  email: boolean;
  minSeverity: 'INFO' | 'WARNING' | 'CRITICAL';
}
const DEFAULT_PREFS: NotifyPrefs = { email: true, minSeverity: 'CRITICAL' };
const RANK = { INFO: 0, WARNING: 1, CRITICAL: 2 } as const;

@Injectable()
export class AlertNotifier implements OnModuleInit {
  private readonly log = new Logger('Notify');
  readonly channels: NotificationChannel[];

  constructor(private readonly db: DbService, private readonly alerts: AlertsService, @Inject(ENV) env: Env) {
    this.channels = [new EmailChannel(env.SMTP_URL, env.MAIL_FROM)];
  }

  onModuleInit() {
    this.alerts.onRaised((a) => void this.dispatch(a));
  }

  async dispatch(a: AlertMessage) {
    const email = this.channels.find((c) => c.name === 'email');
    if (!email?.enabled) return;
    const users = await this.db.q<{ id: number; name: string; email: string; role: string; notify_prefs: unknown }>(
      `SELECT u.id, u.name, u.email, u.role, u.notify_prefs FROM users u WHERE u.company_id = ? AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       AND (u.role <> 'MANAGER' OR u.id = (SELECT manager_id FROM employees WHERE id = ?))`,
      [a.companyId, a.employeeId],
    );
    for (const u of users) {
      const p = { ...DEFAULT_PREFS, ...parseJson<Partial<NotifyPrefs>>(u.notify_prefs, {}) };
      if (!p.email || RANK[a.severity as keyof typeof RANK] < RANK[p.minSeverity]) continue;
      await email.send({ email: u.email, name: u.name }, a).catch((e: Error) => this.log.warn('Email failed: ' + e.message));
    }
  }
}

class PrefsDto {
  @IsOptional() @IsBoolean() email?: boolean;
  @IsOptional() @IsIn(['INFO', 'WARNING', 'CRITICAL']) minSeverity?: NotifyPrefs['minSeverity'];
}

@Dashboard()
@Controller('admin/me/notifications')
export class NotificationPrefsController {
  constructor(private readonly db: DbService, private readonly notifier: AlertNotifier) {}

  @Get()
  async get(@Auth() who: AdminPrincipal) {
    const r = await this.db.one<{ notify_prefs: unknown }>('SELECT notify_prefs FROM users WHERE id = ?', [who.id]);
    return { ...DEFAULT_PREFS, ...parseJson<Partial<NotifyPrefs>>(r?.notify_prefs, {}), channels: this.notifier.channels.map((c) => ({ name: c.name, enabled: c.enabled })) };
  }

  @Put()
  async put(@Auth() who: AdminPrincipal, @Body() dto: PrefsDto) {
    const cur = await this.get(who);
    const next = { email: dto.email ?? cur.email, minSeverity: dto.minSeverity ?? cur.minSeverity };
    await this.db.exec('UPDATE users SET notify_prefs = ? WHERE id = ?', [JSON.stringify(next), who.id]);
    return this.get(who);
  }
}

@Module({ controllers: [NotificationPrefsController], providers: [AlertNotifier] })
export class AlertNotifierModule {}
