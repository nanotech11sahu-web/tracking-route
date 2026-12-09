import { Body, Controller, Get, Put } from '@nestjs/common';
import { AdminOnly, Auth, Dashboard, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AppError } from '../common/errors';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from './settings.service';
import { MapsService } from '../maps/maps.service';

@Controller('admin/settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly push: NotificationsService, private readonly maps: MapsService) {}

  @Dashboard() @Get()
  get(@Auth() who: AdminPrincipal) {
    return this.settings.get(who.companyId);
  }

  @Dashboard() @Get('map')
  async map(@Auth() who: AdminPrincipal) {
    const s = await this.settings.get(who.companyId);
    return { ...this.maps.tileConfig(s.mapProvider), usage: await this.maps.usage(who.companyId), geocoder: this.maps.geocoder?.name ?? 'off', roads: this.maps.roads.name };
  }

  @AdminOnly() @Put()
  async put(@Auth() who: AdminPrincipal, @Body() body: unknown, @Meta() meta: ReqMeta) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('VALIDATION_FAILED', 'Send a JSON object of settings');
    const { before, after } = await this.settings.update(who.companyId, body as Record<string, unknown>);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'settings.update', entity: 'settings', entityId: who.companyId, before, after, ...meta });
    const push = await this.push.toCompany(who.companyId, 'CONFIG_UPDATED');
    return { settings: after, push };
  }
}
