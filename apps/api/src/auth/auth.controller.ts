import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError } from '../common/errors';
import { AdminLoginDto, EmployeeLoginDto, LogoutDto, RefreshDto } from './auth.dto';
import { AuthService } from './auth.service';
import { Meta, Public, ReqMeta } from './decorators';
import { TokensService } from './tokens.service';

export const COOKIE = 'ft_rt';
export const cookieOpts = (secure: boolean) => ({ httpOnly: true, secure, sameSite: 'strict' as const, path: '/api/v1/auth', maxAge: 30 * 86400000 });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly tokens: TokensService) {}

  @Public() @Post('employee/login') @HttpCode(200)
  employeeLogin(@Body() dto: EmployeeLoginDto, @Meta() meta: ReqMeta) {
    return this.auth.employeeLogin(dto, meta);
  }

  @Public() @Post('admin/login') @HttpCode(200)
  async adminLogin(@Body() dto: AdminLoginDto, @Meta() meta: ReqMeta, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.adminLogin(dto, meta);
    res.cookie(COOKIE, r.tokens.refreshToken, cookieOpts(req.secure));
    return { accessToken: r.tokens.accessToken, expiresIn: r.tokens.accessExpiresIn, tokenType: 'Bearer', user: r.user };
  }

  @Public() @Post('refresh') @HttpCode(200)
  async refresh(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const fromCookie = (req.cookies as Record<string, string> | undefined)?.[COOKIE];
    const token = dto.refreshToken ?? fromCookie;
    if (!token) throw new AppError('UNAUTHENTICATED', 'Please log in again');
    const r = await this.auth.refresh(token, dto.deviceId ?? (req.headers['x-device-id'] as string | undefined));
    if (r.kind === 'USER' && !dto.refreshToken) {
      res.cookie(COOKIE, r.tokens.refreshToken, cookieOpts(req.secure));
      return { accessToken: r.tokens.accessToken, expiresIn: r.tokens.accessExpiresIn, tokenType: 'Bearer' };
    }
    return this.auth.tokenView(r.tokens);
  }

  @Public() @Post('logout') @HttpCode(200)
  async logout(@Body() dto: LogoutDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = dto.refreshToken ?? (req.cookies as Record<string, string> | undefined)?.[COOKIE];
    if (token) await this.tokens.revoke(token);
    res.clearCookie(COOKIE, { path: '/api/v1/auth' });
    return { loggedOut: true };
  }
}
