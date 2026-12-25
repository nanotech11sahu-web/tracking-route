import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';
import type Redis from 'ioredis';
import { WebSocket, WebSocketServer } from 'ws';
import type { WsEvent } from '@fieldtrack/shared';
import { ENV, Env } from '../config/env';
import { TokensService } from '../auth/tokens.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { RedisService } from '../infra/redis.service';
import { DirectoryService } from './directory.service';
import { CompanyAccessService } from '../tenancy/company-access.service';

interface Client {
  ws: WebSocket;
  who: AuthPrincipal;
  subs: Set<string>;
}

interface Envelope {
  companyId: number;
  employeeId: number | null;
  event: WsEvent;
  payload: Record<string, unknown>;
}

const CHANNEL = 'ft:ws';
const LOCATION_THROTTLE_MS = 5000;

@Injectable()
export class WsHub implements OnModuleDestroy {
  private readonly log = new Logger('Ws');
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  private readonly clients = new Set<Client>();
  private readonly lastLocationAt = new Map<number, number>();
  private readonly pendingLocation = new Map<number, { env: Envelope; timer: NodeJS.Timeout }>();
  private sub: Redis | null = null;
  private pingTimer?: NodeJS.Timeout;

  constructor(
    private readonly tokens: TokensService,
    private readonly dir: DirectoryService,
    private readonly redis: RedisService,
    private readonly companies: CompanyAccessService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get connections() {
    return this.clients.size;
  }

  attach(server: Server) {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => void this.onUpgrade(req, socket, head));
    if (this.env.REDIS_URL) {
      this.sub = this.redis.create(this.env.REDIS_URL);
      this.sub.on('message', (_ch: string, msg: string) => {
        try {
          this.deliver(JSON.parse(msg) as Envelope);
        } catch {
          /* ignore malformed */
        }
      });
      this.sub.connect().then(() => this.sub?.subscribe(CHANNEL)).catch(() => undefined);
    }
    this.pingTimer = setInterval(() => {
      this.clients.forEach((c) => c.ws.readyState === WebSocket.OPEN && c.ws.ping());
      void this.dropBlocked();
    }, 30000);
    this.log.log('WebSocket endpoint ready at /ws');
  }

  private async onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = new URL(req.url || '/', 'http://x');
    if (url.pathname !== '/ws') return;
    const token = url.searchParams.get('token');
    const key = url.searchParams.get('key');
    if (!token) {
      if (this.env.TEST_KEY && key === this.env.TEST_KEY) {
        return this.wss.handleUpgrade(req, socket, head, (ws) => {
          ws.on('message', (m) => ws.send('pong: ' + String(m).slice(0, 100)));
          ws.send(JSON.stringify({ event: 'hello', payload: { diagnostics: true } }));
        });
      }
      socket.destroy();
      return;
    }
    let who: AuthPrincipal;
    try {
      who = await this.tokens.verifyAccess(token);
    } catch {
      socket.destroy();
      return;
    }
    if (who.kind !== 'USER' || !(await this.companies.allowed(who.companyId).catch(() => false))) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const client: Client = { ws, who, subs: new Set() };
      this.clients.add(client);
      ws.on('close', () => this.clients.delete(client));
      ws.on('error', () => this.clients.delete(client));
      ws.on('message', (m) => this.onMessage(client, String(m)));
      ws.send(JSON.stringify({ event: 'hello', payload: { role: who.role } }));
    });
  }

  /** Closes live connections of companies whose plan ran out or that were suspended after they connected. */
  async dropBlocked() {
    for (const c of [...this.clients]) {
      if (await this.companies.allowed(c.who.companyId).catch(() => true)) continue;
      this.clients.delete(c);
      c.ws.close(4402, 'subscription');
    }
  }

  private onMessage(c: Client, raw: string) {
    let msg: { action?: string; employeeId?: string };
    try {
      msg = JSON.parse(raw) as { action?: string; employeeId?: string };
    } catch {
      return;
    }
    if (msg.action === 'ping') return c.ws.send(JSON.stringify({ event: 'pong', payload: {} }));
    if (!msg.employeeId || !/^\d+$/.test(msg.employeeId)) return;
    if (msg.action === 'subscribe' && c.subs.size < 50) c.subs.add(msg.employeeId);
    if (msg.action === 'unsubscribe') c.subs.delete(msg.employeeId);
  }

  emit(companyId: number, employeeId: number | null, event: WsEvent, payload: Record<string, unknown>) {
    const env: Envelope = { companyId, employeeId, event, payload };
    if (event === 'employee.location' && employeeId !== null) return this.throttledLocation(env, employeeId);
    this.publish(env);
  }

  private throttledLocation(env: Envelope, employeeId: number) {
    const now = Date.now();
    const last = this.lastLocationAt.get(employeeId) ?? 0;
    const pending = this.pendingLocation.get(employeeId);
    if (now - last >= LOCATION_THROTTLE_MS && !pending) {
      this.lastLocationAt.set(employeeId, now);
      return this.publish(env);
    }
    if (pending) {
      pending.env = env;
      return;
    }
    const timer = setTimeout(() => {
      const p = this.pendingLocation.get(employeeId);
      this.pendingLocation.delete(employeeId);
      if (!p) return;
      this.lastLocationAt.set(employeeId, Date.now());
      this.publish(p.env);
    }, LOCATION_THROTTLE_MS - (now - last));
    this.pendingLocation.set(employeeId, { env, timer });
  }

  private publish(env: Envelope) {
    const r = this.redis.available;
    if (r && this.sub) {
      r.publish(CHANNEL, JSON.stringify(env)).catch(() => this.deliver(env));
      return;
    }
    this.deliver(env);
  }

  private deliver(env: Envelope) {
    if (!this.clients.size) return;
    if (env.employeeId === null) return this.send(env, null);
    void this.dir.get(env.employeeId).then((emp) => this.send(env, emp)).catch(() => undefined);
  }

  private send(env: Envelope, emp: { managerId: number | null } | null) {
    const msg = JSON.stringify({ event: env.event, payload: env.payload });
    for (const c of this.clients) {
      if (c.ws.readyState !== WebSocket.OPEN || c.who.companyId !== env.companyId) continue;
      if (c.who.role === 'MANAGER' && (!emp || emp.managerId !== c.who.id)) continue;
      c.ws.send(msg);
    }
  }

  onModuleDestroy() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pendingLocation.forEach((p) => clearTimeout(p.timer));
    this.sub?.disconnect();
    this.clients.forEach((c) => c.ws.terminate());
  }
}
