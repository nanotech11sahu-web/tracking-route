import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { EMPLOYEE_STATUSES, EmployeeStatus, PATTERNS } from '@fieldtrack/shared';

const WORK_DAYS = /^[1-7](,[1-7]){0,6}$/;

export class CreateEmployeeDto {
  @Matches(PATTERNS.employeeCode, { message: 'employeeCode must be 3-20 capital letters, digits or -' }) employeeCode: string;
  @Matches(PATTERNS.name, { message: "name must be 2-80 letters, spaces, . ' -" }) name: string;
  @Matches(PATTERNS.phone, { message: 'phone must be a 10-digit Indian mobile number' }) phone: string;
  @IsOptional() @IsEmail() @MaxLength(190) email?: string;
  @IsString() @Length(8, 64) password: string;
  @IsOptional() @Matches(/^\d+$/) managerId?: string;
  @IsOptional() @IsString() @Length(1, 60) team?: string;
  @IsOptional() @Matches(PATTERNS.hhmm, { message: 'shiftStart must be HH:mm' }) shiftStart?: string;
  @IsOptional() @Matches(PATTERNS.hhmm, { message: 'shiftEnd must be HH:mm' }) shiftEnd?: string;
  @IsOptional() @Matches(WORK_DAYS, { message: 'workDays must be like 1,2,3,4,5,6 (1 = Monday)' }) workDays?: string;
}

export class UpdateEmployeeDto {
  @IsOptional() @Matches(PATTERNS.name, { message: "name must be 2-80 letters, spaces, . ' -" }) name?: string;
  @IsOptional() @Matches(PATTERNS.phone, { message: 'phone must be a 10-digit Indian mobile number' }) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(190) email?: string | null;
  @IsOptional() @Matches(/^\d+$/) managerId?: string | null;
  @IsOptional() @IsString() @Length(1, 60) team?: string | null;
  @IsOptional() @Matches(PATTERNS.hhmm) shiftStart?: string;
  @IsOptional() @Matches(PATTERNS.hhmm) shiftEnd?: string;
  @IsOptional() @Matches(WORK_DAYS) workDays?: string;
  @IsOptional() @IsIn(EMPLOYEE_STATUSES) status?: EmployeeStatus;
}

export class ResetPasswordDto {
  @IsString() @Length(8, 64) password: string;
}

export class EmployeeListQuery {
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @IsOptional() @IsString() @MaxLength(60) team?: string;
  @IsOptional() @Matches(/^\d+$/) managerId?: string;
  @IsOptional() @IsIn(EMPLOYEE_STATUSES) status?: EmployeeStatus;
  @IsOptional() @IsIn(['true', 'false']) deviceBound?: string;
  @IsOptional() @IsIn(['name', 'employeeCode', 'createdAt', 'lastLoginAt']) sort?: string;
  @IsOptional() @IsIn(['asc', 'desc']) order?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() limit?: string;
}
