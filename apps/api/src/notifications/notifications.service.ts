import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';

export type PushType = 'LOCATE_NOW' | 'FORCE_PUNCH_OUT' | 'DEVICE_UNBOUND' | 'CONFIG_UPDATED' | 'LOGOUT' | 'NOTICE';

export interface PushSender {
  send(token: string, data: Record<string, string>): Promise<void>;
}

export const PUSH_SENDER = Symbol('PUSH_SENDER');

export class FirebasePushSender implements PushSender {
  private messaging: { send(m: { token: string; data: Record<string, string>; android: { priority: 'high'; ttl: number } }): Promise<string> } | null = null;

  constructor(private readonly b64: string) {}

  private async init() {
    if (this.messaging || !this.b64) return;
    const admin = await import('firebase-admin');
    const cred = JSON.parse(Buffer.from(this.b64, 'base64').toString('utf8')) as Record<string, string>;
    const app = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(cred) });
    this.messaging = app.messaging();
  }

  async send(token: string, data: Record<string, string>) {
    await this.init();
    if (!this.messaging) throw new Error('Push is not configured');
    await this.messaging.send({ token, data, android: { priority: 'high', ttl: 3600_000 } });
  }
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly log = new Logger('Push');
  readonly enabled: boolean;
  private sender: PushSender | null = null;

  constructor(private readonly db: DbService, @Inject(ENV) env: Env) {
    this.enabled = !!env.FIREBASE_SERVICE_ACCOUNT_B64;
    if (this.enabled) this.sender = new FirebasePushSender(env.FIREBASE_SERVICE_ACCOUNT_B64);
  }

  onModuleInit() {
    if (!this.enabled) this.log.log('FIREBASE_SERVICE_ACCOUNT_B64 not set: push messages are disabled');
  }

  setSender(sender: PushSender | null) {
    this.sender = sender;
  }

  async toEmployee(employeeId: number, type: PushType, extra: Record<string, string> = {}, fcmToken?: string | null): Promise<{ sent: boolean; reason?: string }> {
    let token = fcmToken ?? null;
    if (!token) {
      const d = await this.db.one<{ fcm_token: string | null }>('SELECT fcm_token FROM devices WHERE employee_id = ? AND is_active = 1', [employeeId]);
      token = d?.fcm_token ?? null;
    }
    if (!this.sender) return { sent: false, reason: 'PUSH_DISABLED' };
    if (!token) return { sent: false, reason: 'NO_FCM_TOKEN' };
    try {
      await this.sender.send(token, { type, sentAt: new Date().toISOString(), ...extra });
      return { sent: true };
    } catch (e) {
      this.log.warn(`Push ${type} to employee ${employeeId} failed: ${(e as Error).message}`);
      return { sent: false, reason: 'SEND_FAILED' };
    }
  }

  async toCompany(companyId: number, type: PushType) {
    const rows = await this.db.q<{ employee_id: number; fcm_token: string }>('SELECT employee_id, fcm_token FROM devices WHERE company_id = ? AND is_active = 1 AND fcm_token IS NOT NULL', [companyId]);
    let sent = 0;
    for (const r of rows) if ((await this.toEmployee(r.employee_id, type, {}, r.fcm_token)).sent) sent++;
    return { sent, total: rows.length };
  }
}
