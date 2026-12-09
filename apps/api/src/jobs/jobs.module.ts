import { Global, Module } from '@nestjs/common';
import { JobRunner } from './job-runner';
import { SchedulerService } from './scheduler.service';

@Global()
@Module({ providers: [JobRunner, SchedulerService], exports: [JobRunner, SchedulerService] })
export class JobsModule {}
