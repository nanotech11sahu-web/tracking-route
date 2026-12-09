import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DEVICE_EVENT_TYPES, DeviceEventType } from '@fieldtrack/shared';
import { DeviceStateDto } from '../auth/auth.dto';

export class PointDto {
  @IsString() @Length(8, 64) clientPointId: string;
  @IsOptional() @IsString() @MaxLength(64) sessionId?: string;
  @IsNumber({ maxDecimalPlaces: 7 }) @Min(-90) @Max(90) lat: number;
  @IsNumber({ maxDecimalPlaces: 7 }) @Min(-180) @Max(180) lng: number;
  @IsOptional() @IsNumber() @Min(0) @Max(5000) accuracyM?: number | null;
  @IsOptional() @IsNumber() @Min(-1000) @Max(10000) altitudeM?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) speedMps?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(360) bearingDeg?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(360) bearing?: number | null;
  @IsOptional() @IsIn(['fused', 'gps', 'network', 'passive', 'browser']) provider?: string;
  @IsNumber() @Min(0) recordedAt: number;
  @IsOptional() @IsNumber() @Min(0) elapsedRealtimeNanos?: number;
  @IsOptional() @IsNumber() @Min(0) deviceTimeAt?: number;
  @IsOptional() @IsBoolean() isMock?: boolean;
  @IsOptional() @IsBoolean() lowAccuracy?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(100) batteryPct?: number | null;
  @IsOptional() @IsBoolean() isCharging?: boolean | null;
  @IsOptional() @IsIn(['wifi', 'cellular', 'none', 'ethernet', 'unknown']) networkType?: string;
}

export class LocationBatchDto {
  @Matches(/^\d{1,18}$/, { message: 'sessionId must be the server session id' }) sessionId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => PointDto) points: PointDto[];
}

export class EventDto {
  @IsString() @Length(8, 64) clientEventId: string;
  @IsOptional() @Matches(/^\d{1,18}$/) sessionId?: string | null;
  @IsIn(DEVICE_EVENT_TYPES) type: DeviceEventType;
  @IsOptional() @IsObject() payload?: Record<string, unknown>;
  @IsNumber() @Min(0) occurredAt: number;
  @IsOptional() @IsNumber() @Min(0) elapsedRealtimeNanos?: number;
}

export class EventBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EventDto) events: EventDto[];
}

export class HeartbeatDto {
  @IsOptional() @Matches(/^\d{1,18}$/) sessionId?: string | null;
  @IsOptional() @ValidateNested() @Type(() => DeviceStateDto) deviceState?: DeviceStateDto;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) pendingPoints?: number;
}
