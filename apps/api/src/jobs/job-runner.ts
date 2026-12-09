import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ENV, Env } from '../config/env';

type Task = () => Promise<void>;

@Injectable()
export class JobRunner implements OnModuleDestroy {
  private readonly log = new Logger('Jobs');
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly queue: Array<{ key: string; task: Task }> = [];
  private readonly queued = new Set<string>();
  private running = false;
  private stopped = false;
  processed = 0;
  failed = 0;

  constructor(@Inject(ENV) env: Env) {
    if (env.QUEUE_MODE === 'bullmq') this.log.warn('QUEUE_MODE=bullmq is reserved for full mode; running jobs in-process');
  }

  get backlog() {
    return this.queue.length + this.timers.size;
  }

  debounce(key: string, delayMs: number, task: Task) {
    if (this.stopped || this.timers.has(key) || this.queued.has(key)) return;
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        this.enqueue(key, task);
      }, delayMs),
    );
  }

  enqueue(key: string, task: Task) {
    if (this.stopped || this.queued.has(key)) return;
    this.queued.add(key);
    this.queue.push({ key, task });
    void this.drain();
  }

  async runNow(key: string, task: Task) {
    const t = this.timers.get(key);
    if (t) {
      clearTimeout(t);
      this.timers.delete(key);
    }
    await task();
  }

  private async drain() {
    if (this.running) return;
    this.running = true;
    while (this.queue.length) {
      const job = this.queue.shift() as { key: string; task: Task };
      this.queued.delete(job.key);
      try {
        await job.task();
        this.processed++;
      } catch (e) {
        this.failed++;
        this.log.warn(`Job ${job.key} failed: ${(e as Error).message}`);
      }
    }
    this.running = false;
  }

  onModuleDestroy() {
    this.stopped = true;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
  }
}
