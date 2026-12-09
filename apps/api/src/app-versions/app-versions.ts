import { Body, Controller, Get, Injectable, Module, Post, Query, UseInterceptors } from '@nestjs/common';
import { IsBoolean, IsInt, IsOptional, IsString, IsUrl, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { DbService } from '../db/db.service';
import { AppError, isDupError } from '../common/errors';
import { iso } from '../common/time';
import { AdminOnly, Auth, Meta, Mobile, ReqMeta } from '../auth/decorators';
import type { AuthPrincipal } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { IdempotencyInterceptor } from '../infra/idempotency.service';
import { pageLimit } from '../common/ids';

class CreateAppVersionDto {
  @IsInt() @Min(1) @Max(2_000_000_000) versionCode: number;
  @IsString() @Length(1, 30) versionName: string;
  @IsUrl({ protocols: ['https'], require_protocol: true }, { message: 'downloadUrl must be an https URL' }) @MaxLength(500) downloadUrl: string;
  @Matches(/^[a-f0-9]{64}$/i, { message: 'sha256 must be 64 hex characters' }) sha256: string;
  @IsOptional() @IsInt() @Min(1) sizeBytes?: number;
  @IsInt() @Min(1) minSupportedCode: number;
  @IsBoolean() forceUpdate: boolean;
  @IsOptional() @IsString() @MaxLength(2000) releaseNotes?: string;
}

interface Row {
  id: number;
  version_code: number;
  version_name: string;
  download_url: string;
  sha256: string;
  size_bytes: number | null;
  min_supported_code: number;
  force_update: number;
  release_notes: string | null;
  created_at: Date;
}

@Injectable()
export class AppVersionsService {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  view(r: Row) {
    return {
      id: String(r.id), versionCode: r.version_code, versionName: r.version_name, downloadUrl: r.download_url, sha256: r.sha256.toLowerCase(),
      sizeBytes: r.size_bytes, minSupportedCode: r.min_supported_code, forceUpdate: !!r.force_update, releaseNotes: r.release_notes, createdAt: iso(r.created_at),
    };
  }

  async latest(companyId: number) {
    const r = await this.db.one<Row>('SELECT * FROM app_versions WHERE company_id = ? ORDER BY version_code DESC LIMIT 1', [companyId]);
    return r ? this.view(r) : null;
  }

  async list(companyId: number, limit: number) {
    return (await this.db.q<Row>('SELECT * FROM app_versions WHERE company_id = ? ORDER BY version_code DESC LIMIT ?', [companyId, limit])).map((r) => this.view(r));
  }

  async create(who: AuthPrincipal, dto: CreateAppVersionDto, meta: ReqMeta) {
    if (dto.minSupportedCode > dto.versionCode) throw new AppError('VALIDATION_FAILED', 'minSupportedCode cannot be above versionCode', 400, [{ field: 'minSupportedCode', code: 'range', message: 'Must be <= versionCode' }]);
    try {
      const r = await this.db.exec(
        'INSERT INTO app_versions (company_id, version_code, version_name, download_url, sha256, size_bytes, min_supported_code, force_update, release_notes) VALUES (?,?,?,?,?,?,?,?,?)',
        [who.companyId, dto.versionCode, dto.versionName, dto.downloadUrl, dto.sha256.toLowerCase(), dto.sizeBytes ?? null, dto.minSupportedCode, dto.forceUpdate ? 1 : 0, dto.releaseNotes ?? null],
      );
      const v = this.view((await this.db.one<Row>('SELECT * FROM app_versions WHERE id = ?', [r.insertId])) as Row);
      await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'app_version.create', entity: 'app_version', entityId: r.insertId, after: v, ...meta });
      return v;
    } catch (e) {
      if (isDupError(e)) throw new AppError('DUPLICATE', 'This version code is already registered', 409, [{ field: 'versionCode', code: 'duplicate', message: 'Already registered' }]);
      throw e;
    }
  }
}

@Controller()
export class AppVersionsController {
  constructor(private readonly versions: AppVersionsService) {}

  @AdminOnly() @Get('admin/app-versions')
  list(@Auth() who: AuthPrincipal, @Query('limit') limit?: string) {
    return this.versions.list(who.companyId, pageLimit(limit, 20));
  }

  @AdminOnly() @Post('admin/app-versions') @UseInterceptors(IdempotencyInterceptor)
  create(@Auth() who: AuthPrincipal, @Body() dto: CreateAppVersionDto, @Meta() meta: ReqMeta) {
    return this.versions.create(who, dto, meta);
  }

  @Mobile() @Get('mobile/app-version/latest')
  latest(@Auth() who: AuthPrincipal) {
    return this.versions.latest(who.companyId);
  }
}

@Module({ controllers: [AppVersionsController], providers: [AppVersionsService], exports: [AppVersionsService] })
export class AppVersionsModule {}
