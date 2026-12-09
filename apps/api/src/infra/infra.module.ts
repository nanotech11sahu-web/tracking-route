import { Global, Module } from '@nestjs/common';
import { IdempotencyInterceptor, IdempotencyService } from './idempotency.service';
import { RateLimiter } from './rate-limiter.service';
import { RedisService } from './redis.service';

@Global()
@Module({
  providers: [RedisService, RateLimiter, IdempotencyService, IdempotencyInterceptor],
  exports: [RedisService, RateLimiter, IdempotencyService, IdempotencyInterceptor],
})
export class InfraModule {}
