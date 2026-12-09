import { Controller, Get, HttpCode, Inject, Module, Post, Headers } from '@nestjs/common';
import { HealthCheck, HealthCheckService, HealthIndicatorService, TerminusModule } from '@nestjs/terminus';
import { timingSafeEqual } from 'crypto';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';
import { RedisService } from '../infra/redis.service';
import { Public } from '../auth/decorators';
import { AppError } from '../common/errors';
import { SchedulerService } from '../jobs/scheduler.service';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthCheckService, private readonly ind: HealthIndicatorService, private readonly db: DbService, private readonly redis: RedisService) {}

  @Public() @Get('live')
  live() {
    return { status: 'ok', time: new Date().toISOString(), uptimeSec: Math.round(process.uptime()) };
  }

  @Public() @Get('ready') @HealthCheck()
  ready() {
    return this.health.check([
      async () => {
        const i = this.ind.check('database');
        if (!this.db.ready) return i.down({ message: this.db.lastError ?? 'not ready' });
        try {
          await this.db.q('SELECT 1');
          return i.up();
        } catch (e) {
          return i.down({ message: (e as Error).message });
        }
      },
      async () => {
        const i = this.ind.check('redis');
        if (!this.redis.client) return i.up({ mode: 'disabled' });
        return this.redis.up ? i.up({ mode: 'redis' }) : i.down({ message: 'Redis configured but not connected' });
      },
    ]);
  }
}

@Controller('internal/cron')
export class CronController {
  constructor(private readonly scheduler: SchedulerService, @Inject(ENV) private readonly env: Env) {}

  @Public() @Post('tick') @HttpCode(200)
  async tick(@Headers('x-cron-secret') secret: string | undefined) {
    const expected = Buffer.from(this.env.CRON_SECRET);
    const given = Buffer.from(secret ?? '');
    if (!this.env.CRON_SECRET || expected.length !== given.length || !timingSafeEqual(expected, given)) throw new AppError('FORBIDDEN', 'Invalid cron secret');
    return { results: await this.scheduler.tick('cron endpoint') };
  }
}

@Module({ imports: [TerminusModule.forRoot({ errorLogStyle: 'pretty' })], controllers: [HealthController, CronController] })
export class HealthModule {}
