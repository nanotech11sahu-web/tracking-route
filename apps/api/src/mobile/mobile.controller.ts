import { Body, Controller, Get, HttpCode, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { LIMITS } from '@fieldtrack/shared';
import { DbService } from '../db/db.service';
import { AppError } from '../common/errors';
import { CompanyAccessService, loginCodeFor } from '../tenancy/company-access.service';
import { boundingBox, haversine } from '../common/geo';
import { iso, parseDateRange } from '../common/time';
import { Auth, Meta, Mobile, ReqMeta } from '../auth/decorators';
import type { AuthedRequest, EmployeePrincipal } from '../auth/auth.types';
import { SettingsService } from '../settings/settings.service';
import { AttendanceService } from '../attendance/attendance.service';
import { parseForm, punchInSchema, punchOutSchema } from '../attendance/attendance.schemas';
import { IngestionService } from '../tracking/ingestion.service';
import { EventBatchDto, HeartbeatDto, LocationBatchDto } from '../tracking/tracking.dto';

class ConsentDto {
  @IsString() @Length(1, 20) consentVersion: string;
  @IsOptional() @IsNumber() acceptedAt?: number;
}

class FcmDto {
  @IsString() @Length(10, 512) fcmToken: string;
}

class HistoryQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}

class NearbyQuery {
  @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat: number;
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(25) @Max(5000) radiusM?: number;
}

const upload = (field: string) => FileInterceptor(field, { limits: { fileSize: LIMITS.maxUploadBytes, files: 1, fields: 30, fieldSize: 16 * 1024 } });

@Mobile()
@Controller('mobile')
export class MobileController {
  constructor(
    private readonly db: DbService,
    private readonly settings: SettingsService,
    private readonly attendance: AttendanceService,
    private readonly ingest: IngestionService,
    private readonly companies: CompanyAccessService,
  ) {}

  @Get('me')
  async me(@Auth() who: EmployeePrincipal) {
    const e = await this.db.one<{ id: number; employee_code: string; name: string; phone: string; email: string | null; team: string | null; shift_start: string | null; shift_end: string | null; work_days: string; manager_name: string | null }>(
      'SELECT e.*, m.name AS manager_name FROM employees e LEFT JOIN users m ON m.id = e.manager_id WHERE e.id = ? AND e.company_id = ?',
      [who.id, who.companyId],
    );
    if (!e) throw new AppError('NOT_FOUND', 'Employee not found');
    const cfg = await this.settings.get(who.companyId);
    const consent = await this.db.one<{ accepted_at: Date }>('SELECT accepted_at FROM consents WHERE company_id = ? AND employee_id = ? AND version = ?', [who.companyId, who.id, cfg.consentVersion]);
    const open = await this.db.one<{ id: number }>("SELECT id FROM work_sessions WHERE company_id = ? AND employee_id = ? AND status = 'OPEN'", [who.companyId, who.id]);
    return {
      id: String(e.id), employeeCode: loginCodeFor((await this.companies.get(who.companyId))?.loginCode ?? null, e.employee_code), name: e.name, phone: e.phone, email: e.email, team: e.team, managerName: e.manager_name,
      shiftStart: e.shift_start ?? cfg.shiftStart, shiftEnd: e.shift_end ?? cfg.shiftEnd, workDays: e.work_days,
      consentVersion: cfg.consentVersion, consentAccepted: !!consent, consentAcceptedAt: iso(consent?.accepted_at),
      openSessionId: open ? String(open.id) : null,
    };
  }

  @Get('config')
  config(@Auth() who: EmployeePrincipal) {
    return this.settings.mobileConfig(who.companyId);
  }

  @Post('consent') @HttpCode(200)
  consent(@Auth() who: EmployeePrincipal, @Body() dto: ConsentDto, @Meta() meta: ReqMeta) {
    const at = dto.acceptedAt ? new Date(dto.acceptedAt) : new Date();
    const safe = Number.isFinite(at.getTime()) && at.getTime() <= Date.now() + 120000 ? at : new Date();
    return this.attendance.recordConsent(who, dto.consentVersion, safe, meta);
  }

  @Patch('fcm-token')
  async fcm(@Auth() who: EmployeePrincipal, @Body() dto: FcmDto) {
    await this.db.exec('UPDATE devices SET fcm_token = ? WHERE employee_id = ? AND is_active = 1 AND device_id = ?', [dto.fcmToken, who.id, who.deviceId]);
    return { updated: true };
  }

  @Post('attendance/punch-in') @HttpCode(200) @UseInterceptors(upload('selfie'))
  punchIn(@Auth() who: EmployeePrincipal, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: AuthedRequest, @Meta() meta: ReqMeta) {
    const input = parseForm(punchInSchema, body);
    return this.attendance.punchIn(who, input, file?.buffer, { appVersion: req.headers['x-app-version'] as string | undefined, skewMs: req.requestTimeSkewMs, meta });
  }

  @Post('attendance/punch-out') @HttpCode(200) @UseInterceptors(upload('selfie'))
  punchOut(@Auth() who: EmployeePrincipal, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: ReqMeta) {
    return this.attendance.punchOut(who, parseForm(punchOutSchema, body), file?.buffer, { meta });
  }

  @Get('attendance/today')
  today(@Auth() who: EmployeePrincipal) {
    return this.attendance.today(who);
  }

  @Get('attendance/history')
  history(@Auth() who: EmployeePrincipal, @Query() q: HistoryQuery) {
    const r = parseDateRange(q.from, q.to, LIMITS.maxDetailRangeDays, 7);
    return this.attendance.history(who, r.from, r.to);
  }

  @Post('locations/batch') @HttpCode(200)
  locations(@Auth() who: EmployeePrincipal, @Body() dto: LocationBatchDto, @Req() req: AuthedRequest) {
    return this.ingest.locations(who, dto, req.requestTimeSkewMs);
  }

  @Post('events/batch') @HttpCode(200)
  events(@Auth() who: EmployeePrincipal, @Body() dto: EventBatchDto) {
    return this.ingest.events(who, dto);
  }

  @Post('heartbeat') @HttpCode(200)
  heartbeat(@Auth() who: EmployeePrincipal, @Body() dto: HeartbeatDto, @Req() req: AuthedRequest) {
    return this.ingest.heartbeat(who, dto, req.headers['x-app-version'] as string | undefined);
  }

  @Get('clients')
  async clients(@Auth() who: EmployeePrincipal, @Query() q: NearbyQuery) {
    const radius = q.radiusM ?? (await this.settings.get(who.companyId)).visitRadiusM * 10;
    const b = boundingBox(q.lat, q.lng, radius);
    const rows = await this.db.q<{ id: number; name: string; phone: string | null; type: string | null; address: string | null; lat: number; lng: number; radius_m: number; verified: number }>(
      'SELECT id, name, phone, type, address, lat, lng, radius_m, verified FROM clients WHERE company_id = ? AND deleted_at IS NULL AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? LIMIT 500',
      [who.companyId, b.minLat, b.maxLat, b.minLng, b.maxLng],
    );
    return rows
      .map((c) => ({ id: String(c.id), name: c.name, phone: c.phone, type: c.type, address: c.address, lat: c.lat, lng: c.lng, radiusM: c.radius_m, verified: !!c.verified, distanceM: Math.round(haversine(q.lat, q.lng, c.lat, c.lng)) }))
      .filter((c) => c.distanceM <= radius)
      .sort((a, b2) => a.distanceM - b2.distanceM)
      .slice(0, 50);
  }
}
