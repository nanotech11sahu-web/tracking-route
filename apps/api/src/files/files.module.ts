import { Controller, Get, Global, Module, Param } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { Auth, Dashboard } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AppError, notFound } from '../common/errors';
import { scopeClause } from '../common/scope';
import { FileService } from './file.service';

@Dashboard()
@Controller('admin/files')
export class FilesController {
  constructor(private readonly files: FileService, private readonly db: DbService) {}

  @Get(':key')
  async signed(@Auth() who: AdminPrincipal, @Param('key') key: string) {
    const publicId = decodeURIComponent(key);
    if (!publicId.startsWith(`fieldtrack/${who.companyId}/`) || publicId.length > 255) throw notFound('File');
    const scope = scopeClause(who, 'e');
    const owner = await this.db.one(
      `SELECT s.id FROM work_sessions s JOIN employees e ON e.id = s.employee_id WHERE s.company_id = ? AND (s.punch_in_selfie_id = ? OR s.punch_out_selfie_id = ?) AND ${scope.sql}
       UNION ALL SELECT v.id FROM visits v JOIN employees e ON e.id = v.employee_id WHERE v.company_id = ? AND JSON_CONTAINS(v.photo_ids, JSON_QUOTE(?)) AND ${scope.sql}
       UNION ALL SELECT e.id FROM employees e WHERE e.company_id = ? AND e.photo_id = ? AND ${scope.sql} LIMIT 1`,
      [who.companyId, publicId, publicId, ...scope.params, who.companyId, publicId, ...scope.params, who.companyId, publicId, ...scope.params],
    );
    if (!owner) throw notFound('File');
    if (!this.files.configured) throw new AppError('STORAGE_UNAVAILABLE', 'Photo storage is not configured');
    return { url: this.files.signedUrl(publicId, 300), expiresInSec: 300 };
  }
}

@Global()
@Module({ controllers: [FilesController], providers: [FileService], exports: [FileService] })
export class FilesModule {}
