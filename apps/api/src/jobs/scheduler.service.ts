import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { DbService } from '../db/db.service';

export interface ScheduledJob {
  name: string;
  everySec: number;
  run: () => Promise<unknown>;
}

@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Scheduler');
  private readonly jobs: ScheduledJob[] = [];
  private timer?: NodeJS.Timeout;
  private ticking = false;

  constructor(private readonly db: DbService, @Inject(ENV) private readonly env: Env) {}

  register(job: ScheduledJob) {
    this.jobs.push(job);
  }

  onApplicationBootstrap() {
    if (this.env.SCHEDULER === 'off') return;
    void this.db.whenReady().then(() => this.tick('boot catch-up'));
    this.timer = setInterval(() => void this.tick('timer'), 20000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async take(name: string, everySec: number): Promise<boolean> {
    await this.db.exec('INSERT IGNORE INTO jobs_lock (name, locked_until) VALUES (?, ?)', [name, new Date(0)]);
    const r = await this.db.exec('UPDATE jobs_lock SET locked_until = ?, last_run_at = NOW(3) WHERE name = ? AND locked_until <= NOW(3)', [new Date(Date.now() + (everySec - 2) * 1000), name]);
    return r.affectedRows === 1;
  }

  async tick(source: string): Promise<Array<{ job: string; ran: boolean; result?: unknown; error?: string }>> {
    if (!this.db.ready || this.ticking) return [];
    this.ticking = true;
    const out: Array<{ job: string; ran: boolean; result?: unknown; error?: string }> = [];
    try {
      for (const job of this.jobs) {
        let got = false;
        try {
          got = await this.take(job.name, job.everySec);
          if (!got) {
            out.push({ job: job.name, ran: false });
            continue;
          }
          const result = await job.run();
          out.push({ job: job.name, ran: true, result });
        } catch (e) {
          this.log.warn(`${job.name} (${source}) failed: ${(e as Error).message}`);
          out.push({ job: job.name, ran: got, error: (e as Error).message });
        }
      }
    } finally {
      this.ticking = false;
    }
    return out;
  }

  async status() {
    const rows = await this.db.q<{ name: string; locked_until: Date; last_run_at: Date | null }>('SELECT name, locked_until, last_run_at FROM jobs_lock ORDER BY name');
    return rows.map((r) => ({ name: r.name, lastRunAt: r.last_run_at ? new Date(r.last_run_at).toISOString() : null, nextAfter: new Date(r.locked_until).toISOString() }));
  }
}
