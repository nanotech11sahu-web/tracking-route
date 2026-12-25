import { Module, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import type { IncomingMessage } from 'http';
import { randomUUID } from 'crypto';
import { ENV, Env, loadEnv } from './config/env';
import { DbModule } from './db/db.module';
import { InfraModule } from './infra/infra.module';
import { AuthCoreModule } from './auth/auth-core.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { AuditApiModule } from './audit/audit.controller';
import { AuditModule } from './audit/audit.service';
import { SettingsModule } from './settings/settings.module';
import { SettingsController } from './settings/settings.controller';
import { LiveModule } from './live/live.module';
import { AlertsModule } from './alerts/alerts.module';
import { NotificationsModule } from './notifications/notifications.module';
import { FilesModule } from './files/files.module';
import { JobsModule } from './jobs/jobs.module';
import { EmployeesModule } from './employees/employees.module';
import { UsersModule } from './users/users.controller';
import { AppVersionsModule } from './app-versions/app-versions';
import { TrackingModule } from './tracking/tracking.module';
import { HealthModule } from './health/health.module';
import { DiagnosticsModule } from './diagnostics/diagnostics.module';
import { MapsModule } from './maps/maps.service';
import { ReportsModule } from './reports/reports.controller';
import { AnalyticsModule } from './analytics/analytics';
import { AlertNotifierModule } from './notifications/alert-notifier';
import { ClientsModule } from './clients/clients';
import { BusinessesModule } from './businesses/businesses';
import { GeofencesModule } from './geofences/geofences';
import { SignupModule } from './tenancy/signup';
import { PlatformModule } from './tenancy/platform';
import { EnvelopeInterceptor, ErrorFilter } from './common/http';
import type { AuthedRequest } from './auth/auth.types';

class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const r = req as unknown as AuthedRequest;
    return r.auth ? `${r.auth.kind}:${r.auth.id}` : String(r.ip ?? 'anon');
  }
}

export function buildAppModule(env: Env = loadEnv()) {
  @Module({
    imports: [
      LoggerModule.forRoot({
        forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
        pinoHttp: {
          level: env.LOG_LEVEL,
          genReqId: (req: IncomingMessage) => (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) || randomUUID(),
          redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'req.body.password', 'req.body.refreshToken', 'res.headers["set-cookie"]', '*.phone', '*.password'], censor: '[redacted]' },
          autoLogging: { ignore: (req: IncomingMessage) => (req.url ?? '').startsWith('/api/v1/health') || !(req.url ?? '').startsWith('/api/') },
          customProps: () => ({ app: 'fieldtrack-api' }),
        },
      }),
      ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 120 }]),
      { module: class EnvModule {}, global: true, providers: [{ provide: ENV, useValue: env }], exports: [ENV] },
      DbModule,
      InfraModule,
      AuthCoreModule,
      AuditModule,
      SettingsModule,
      LiveModule,
      NotificationsModule,
      FilesModule,
      MapsModule,
      ClientsModule,
      BusinessesModule,
      GeofencesModule,
      ReportsModule,
      AnalyticsModule,
      AlertNotifierModule,
      JobsModule,
      AlertsModule,
      AuthModule,
      EmployeesModule,
      UsersModule,
      AppVersionsModule,
      AuditApiModule,
      TrackingModule,
      HealthModule,
      DiagnosticsModule,
      SignupModule,
      PlatformModule,
    ],
    controllers: [SettingsController],
    providers: [
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_GUARD, useClass: UserThrottlerGuard },
      { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
      { provide: APP_FILTER, useClass: ErrorFilter },
    ],
  })
  class AppModule {}
  return AppModule;
}
