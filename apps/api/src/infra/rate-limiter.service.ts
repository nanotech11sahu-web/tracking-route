import { Injectable } from '@nestjs/common';
import { AppError } from '../common/errors';
import { RedisService } from './redis.service';

@Injectable()
export class RateLimiter {
  private readonly mem = new Map<string, { n: number; until: number }>();
  private lastSweep = Date.now();

  constructor(private readonly redis: RedisService) {}

  async hit(key: string, limit: number, windowSec: number): Promise<number> {
    const r = this.redis.available;
    if (r) {
      try {
        const k = 'ft:rl:' + key;
        const res = await r.multi().incr(k).expire(k, windowSec, 'NX').exec();
        return Number(res?.[0]?.[1] ?? 0);
      } catch {
        /* fall through to memory */
      }
    }
    const now = Date.now();
    if (now - this.lastSweep > 60000) {
      for (const [k, v] of this.mem) if (v.until < now) this.mem.delete(k);
      this.lastSweep = now;
    }
    const cur = this.mem.get(key);
    if (!cur || cur.until < now) {
      this.mem.set(key, { n: 1, until: now + windowSec * 1000 });
      return 1;
    }
    cur.n++;
    return cur.n;
  }

  async enforce(key: string, limit: number, windowSec: number): Promise<void> {
    if ((await this.hit(key, limit, windowSec)) > limit) throw new AppError('RATE_LIMITED', 'Too many requests. Please wait a moment and try again.');
  }
}
