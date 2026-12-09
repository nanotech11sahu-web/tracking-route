import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsInt, IsNumber, IsObject, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PATTERNS } from '@fieldtrack/shared';

export class DeviceInfoDto {
  @IsString() @Length(4, 100) deviceId: string;
  @IsOptional() @IsString() @Length(4, 100) installId?: string;
  @IsOptional() @IsString() @MaxLength(60) manufacturer?: string;
  @IsOptional() @IsString() @MaxLength(80) model?: string;
  @IsOptional() @IsString() @MaxLength(30) osVersion?: string;
  @IsOptional() @IsString() @MaxLength(30) appVersion?: string;
  @IsOptional() @IsString() @MaxLength(512) fcmToken?: string;
}

export class DeviceStateDto {
  @IsOptional() @IsString() @MaxLength(60) manufacturer?: string;
  @IsOptional() @IsString() @MaxLength(80) model?: string;
  @IsOptional() @IsString() @MaxLength(30) androidVersion?: string;
  @IsOptional() @IsString() @MaxLength(30) appVersion?: string;
  @IsOptional() @IsInt() @Min(0) appBuild?: number;
  @IsOptional() @IsBoolean() isRooted?: boolean;
  @IsOptional() @IsBoolean() isEmulator?: boolean;
  @IsOptional() @IsBoolean() devOptionsEnabled?: boolean;
  @IsOptional() @IsBoolean() adbEnabled?: boolean;
  @IsOptional() @IsBoolean() autoTimeEnabled?: boolean;
  @IsOptional() @IsString({ each: true }) @MaxLength(200, { each: true }) mockAppDetected?: string[];
  @IsOptional() @IsBoolean() locationEnabled?: boolean;
  @IsOptional() @IsBoolean() backgroundLocationGranted?: boolean;
  @IsOptional() @IsBoolean() preciseLocationGranted?: boolean;
  @IsOptional() @IsBoolean() notificationsGranted?: boolean;
  @IsOptional() @IsBoolean() batteryOptimizationIgnored?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(100) batteryPct?: number;
  @IsOptional() @IsBoolean() isCharging?: boolean;
  @IsOptional() @IsString() @MaxLength(12) networkType?: string;
  @IsOptional() @IsBoolean() signatureMismatch?: boolean;
}

export class EmployeeLoginDto {
  @IsString() @Matches(PATTERNS.employeeCode, { message: 'employeeCode must be 3-20 capital letters, digits or -' }) employeeCode: string;
  @IsString() @Length(1, 64) password: string;
  @ValidateNested() @Type(() => DeviceInfoDto) @IsObject() device: DeviceInfoDto;
  @IsOptional() @ValidateNested() @Type(() => DeviceStateDto) deviceState?: DeviceStateDto;
  @IsOptional() @IsString() @Matches(/^\d+$/) companyId?: string;
}

export class AdminLoginDto {
  @IsEmail() @MaxLength(190) email: string;
  @IsString() @Length(1, 64) password: string;
  @IsOptional() @IsString() @Matches(/^\d{6}$/) totp?: string;
}

export class RefreshDto {
  @IsOptional() @IsString() @Length(20, 200) refreshToken?: string;
  @IsOptional() @IsString() @Length(4, 100) deviceId?: string;
}

export class LogoutDto {
  @IsOptional() @IsString() @Length(20, 200) refreshToken?: string;
}
