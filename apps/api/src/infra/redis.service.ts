import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV, Env } from '../config/env';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly log = new Logger('Redis');
  readonly client: Redis | null = null;
  up = false;

  constructor(@Inject(ENV) env: Env) {
    if (!env.REDIS_URL) return;
    this.client = this.create(env.REDIS_URL);
    this.client.on('ready', () => {
      this.up = true;
      this.log.log('Redis connected');
    });
    this.client.on('close', () => (this.up = false));
    this.client.on('error', () => (this.up = false));
    this.client.connect().catch(() => undefined);
  }

  create(url: string): Redis {
    return new Redis(url, {
      lazyConnect: true,
      connectTimeout: 8000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (n) => Math.min(n * 1000, 15000),
    });
  }

  get available(): Redis | null {
    return this.client && this.up ? this.client : null;
  }

  get mode(): string {
    return this.client ? (this.up ? 'redis' : 'database (redis down)') : 'database';
  }

  async onModuleDestroy() {
    this.client?.disconnect();
  }
}
