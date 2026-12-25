import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DeviceBindingService } from './device-binding.service';
import { PASSWORD_HASHER, ScryptHasher } from './password.hasher';
import { TokensService } from './tokens.service';
import { AuthGuard } from './auth.guard';
import { CompanyAccessService } from '../tenancy/company-access.service';

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [CompanyAccessService, TokensService, DeviceBindingService, AuthGuard, { provide: PASSWORD_HASHER, useClass: ScryptHasher }],
  exports: [CompanyAccessService, TokensService, DeviceBindingService, AuthGuard, PASSWORD_HASHER, JwtModule],
})
export class AuthCoreModule {}
