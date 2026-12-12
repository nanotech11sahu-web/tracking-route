import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AdminOnly, Auth, Dashboard, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { AppError } from '../common/errors';
import { pageLimit, pageNo, parseId } from '../common/ids';
import { Envelope } from '../common/http';
import { IdempotencyInterceptor } from '../infra/idempotency.service';
import { CreateEmployeeDto, EmployeeListQuery, ResetPasswordDto, UpdateEmployeeDto } from './employees.dto';
import { EmployeesService } from './employees.service';

@Controller('admin/employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Dashboard() @Get()
  async list(@Auth() who: AdminPrincipal, @Query() q: EmployeeListQuery) {
    const r = await this.employees.list(who, q, pageLimit(q.limit));
    const pg = pageNo(q.page);
    return new Envelope(r.items, { nextCursor: r.nextCursor, total: r.total, ...(pg ? { page: pg } : {}) });
  }

  @AdminOnly() @Post() @UseInterceptors(IdempotencyInterceptor)
  create(@Auth() who: AdminPrincipal, @Body() dto: CreateEmployeeDto, @Meta() meta: ReqMeta) {
    return this.employees.create(who, dto, meta);
  }

  @AdminOnly() @Post('import') @HttpCode(200) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  import(@Auth() who: AdminPrincipal, @UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @Meta() meta: ReqMeta) {
    if (!file) throw new AppError('VALIDATION_FAILED', 'Attach a CSV file in the "file" field');
    return this.employees.importCsv(who, file.buffer.toString('utf8'), dryRun === 'true', meta);
  }

  @Dashboard() @Get(':id')
  get(@Auth() who: AdminPrincipal, @Param('id') id: string) {
    return this.employees.get(who, parseId(id));
  }

  @AdminOnly() @Patch(':id')
  update(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() dto: UpdateEmployeeDto, @Meta() meta: ReqMeta) {
    return this.employees.update(who, parseId(id), dto, meta);
  }

  @AdminOnly() @Delete(':id')
  remove(@Auth() who: AdminPrincipal, @Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.employees.remove(who, parseId(id), meta);
  }

  @AdminOnly() @Post(':id/reset-password') @HttpCode(200)
  resetPassword(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() dto: ResetPasswordDto, @Meta() meta: ReqMeta) {
    return this.employees.resetPassword(who, parseId(id), dto.password, meta);
  }

  @AdminOnly() @Post(':id/reset-device') @HttpCode(200)
  resetDevice(@Auth() who: AdminPrincipal, @Param('id') id: string, @Meta() meta: ReqMeta) {
    return this.employees.resetDevice(who, parseId(id), meta);
  }

  @Dashboard() @Post(':id/locate-now') @HttpCode(200)
  locateNow(@Auth() who: AdminPrincipal, @Param('id') id: string) {
    return this.employees.locateNow(who, parseId(id));
  }
}
