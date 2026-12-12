import { Body, Controller, Get, Inject, Injectable, Module, Param, Patch, Post, Query, UseInterceptors } from '@nestjs/common';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { passwordProblems, PATTERNS, USER_ROLES, USER_STATUSES, UserRole, UserStatus } from '@fieldtrack/shared';
import { DbService, Param as P } from '../db/db.service';
import { AppError, isDupError, notFound } from '../common/errors';
import { decodeCursor, encodeCursor, pageLimit, pageNo, parseId } from '../common/ids';
import { iso } from '../common/time';
import { paged } from '../common/http';
import { AdminOnly, Auth, Meta, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal } from '../auth/auth.types';
import { PASSWORD_HASHER, PasswordHasher } from '../auth/password.hasher';
import { TokensService } from '../auth/tokens.service';
import { AuditService } from '../audit/audit.service';
import { IdempotencyInterceptor } from '../infra/idempotency.service';

class CreateUserDto {
  @Matches(PATTERNS.name) name: string;
  @IsEmail() @MaxLength(190) email: string;
  @IsString() @Length(8, 64) password: string;
  @IsIn(USER_ROLES) role: UserRole;
}

class UpdateUserDto {
  @IsOptional() @Matches(PATTERNS.name) name?: string;
  @IsOptional() @IsIn(USER_ROLES) role?: UserRole;
  @IsOptional() @IsIn(USER_STATUSES) status?: UserStatus;
  @IsOptional() @IsString() @Length(8, 64) password?: string;
}

class ListQuery {
  @IsOptional() @IsIn(USER_ROLES) role?: UserRole;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() limit?: string;
}

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  status: string;
  last_login_at: Date | null;
  mfa_secret: string | null;
  created_at: Date;
}

@Injectable()
export class UsersService {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly tokens: TokensService, @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher) {}

  view(u: UserRow) {
    return { id: String(u.id), name: u.name, email: u.email, role: u.role, status: u.status, mfaEnabled: !!u.mfa_secret, lastLoginAt: iso(u.last_login_at), createdAt: iso(u.created_at) };
  }

  private assertCanAssign(who: AdminPrincipal, role: UserRole) {
    if (role === 'SUPER_ADMIN' && who.role !== 'SUPER_ADMIN') throw new AppError('FORBIDDEN', 'Only a super admin can grant the super admin role');
  }

  async list(who: AdminPrincipal, q: ListQuery) {
    const limit = pageLimit(q.limit);
    const where = ['company_id = ?', 'deleted_at IS NULL'];
    const params: P[] = [who.companyId];
    if (q.role) (where.push('role = ?'), params.push(q.role));
    const page = pageNo(q.page);
    if (page) {
      const total = Number((await this.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE ${where.join(' AND ')}`, params))?.n ?? 0);
      const rows = await this.db.q<UserRow>(`SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY id LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
      return { items: rows.map((r) => this.view(r)), nextCursor: null, total, page };
    }
    const cur = decodeCursor(q.cursor);
    if (cur) (where.push('id > ?'), params.push(cur));
    const rows = await this.db.q<UserRow>(`SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY id LIMIT ?`, [...params, limit + 1]);
    return { items: rows.slice(0, limit).map((r) => this.view(r)), nextCursor: rows.length > limit ? encodeCursor(rows[limit - 1].id) : null };
  }

  async create(who: AdminPrincipal, dto: CreateUserDto, meta: ReqMeta) {
    this.assertCanAssign(who, dto.role);
    const pw = passwordProblems(dto.password);
    if (pw) throw new AppError('VALIDATION_FAILED', pw, 400, [{ field: 'password', code: 'weak', message: pw }]);
    try {
      const r = await this.db.exec('INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?,?,?,?,?)', [who.companyId, dto.name.trim(), dto.email.toLowerCase(), await this.hasher.hash(dto.password), dto.role]);
      const u = this.view((await this.db.one<UserRow>('SELECT * FROM users WHERE id = ?', [r.insertId])) as UserRow);
      await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'user.create', entity: 'user', entityId: r.insertId, after: u, ...meta });
      return u;
    } catch (e) {
      if (isDupError(e)) throw new AppError('DUPLICATE', 'A user with this email already exists', 409, [{ field: 'email', code: 'duplicate', message: 'Already in use' }]);
      throw e;
    }
  }

  async update(who: AdminPrincipal, id: number, dto: UpdateUserDto, meta: ReqMeta) {
    const row = await this.db.one<UserRow>('SELECT * FROM users WHERE id = ? AND company_id = ? AND deleted_at IS NULL', [id, who.companyId]);
    if (!row) throw notFound('User');
    if (row.role === 'SUPER_ADMIN' && who.role !== 'SUPER_ADMIN') throw new AppError('FORBIDDEN', 'Only a super admin can change a super admin');
    if (dto.role) this.assertCanAssign(who, dto.role);
    if (id === who.id && (dto.status === 'DISABLED' || (dto.role && dto.role !== row.role))) throw new AppError('FORBIDDEN', 'You cannot disable yourself or change your own role');
    const sets: string[] = [];
    const params: P[] = [];
    if (dto.name) (sets.push('name = ?'), params.push(dto.name.trim()));
    if (dto.role) (sets.push('role = ?'), params.push(dto.role));
    if (dto.status) (sets.push('status = ?'), params.push(dto.status));
    if (dto.password) {
      const pw = passwordProblems(dto.password);
      if (pw) throw new AppError('VALIDATION_FAILED', pw, 400, [{ field: 'password', code: 'weak', message: pw }]);
      sets.push('password_hash = ?', 'failed_login_count = 0', 'locked_until = NULL');
      params.push(await this.hasher.hash(dto.password));
    }
    if (sets.length) await this.db.exec(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
    if (dto.status === 'DISABLED' || dto.password || dto.role) await this.tokens.revokeSubject(who.companyId, 'USER', id);
    const after = this.view((await this.db.one<UserRow>('SELECT * FROM users WHERE id = ?', [id])) as UserRow);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'user.update', entity: 'user', entityId: id, before: this.view(row), after, ...meta });
    return after;
  }
}

@AdminOnly()
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  async list(@Auth() who: AdminPrincipal, @Query() q: ListQuery) {
    return paged(await this.users.list(who, q));
  }

  @Post() @UseInterceptors(IdempotencyInterceptor)
  create(@Auth() who: AdminPrincipal, @Body() dto: CreateUserDto, @Meta() meta: ReqMeta) {
    return this.users.create(who, dto, meta);
  }

  @Patch(':id')
  update(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() dto: UpdateUserDto, @Meta() meta: ReqMeta) {
    return this.users.update(who, parseId(id), dto, meta);
  }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
