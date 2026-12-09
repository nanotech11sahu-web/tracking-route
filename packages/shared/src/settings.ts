import { z } from 'zod';
import { hhmmSchema } from './validation';

export const settingsSchema = z.object({
  trackingIntervalSec: z.number().int().min(60).max(180),
  stationaryIntervalSec: z.number().int().min(60).max(600),
  minDisplacementM: z.number().int().min(0).max(200),
  uploadIntervalSec: z.number().int().min(30).max(900),
  maxBatchSize: z.number().int().min(10).max(500),
  maxAccuracyM: z.number().int().min(10).max(500),
  shiftStart: hhmmSchema,
  shiftEnd: hhmmSchema,
  autoPunchOutAt: hhmmSchema,
  selfieRequiredOnPunchIn: z.boolean(),
  selfieRequiredOnPunchOut: z.boolean(),
  visitRadiusM: z.number().int().min(25).max(1000),
  minSupportedVersionCode: z.number().int().min(0),
  mockPackageList: z.array(z.string().min(3).max(200)).max(200),
  consentVersion: z.string().min(1).max(20),
  noSignalMinutes: z.number().int().min(2).max(120),
  stopRadiusM: z.number().int().min(20).max(500),
  minStopMinutes: z.number().int().min(1).max(60),
  retentionMonths: z.number().int().min(1).max(60),
  blockRiskyDevices: z.boolean(),
  distanceMode: z.enum(['GPS', 'SNAPPED']),
  mapProvider: z.enum(['OSM', 'GOOGLE']),
});
export type CompanySettings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof CompanySettings;

export const DEFAULT_SETTINGS: CompanySettings = {
  trackingIntervalSec: 60,
  stationaryIntervalSec: 180,
  minDisplacementM: 20,
  uploadIntervalSec: 120,
  maxBatchSize: 200,
  maxAccuracyM: 50,
  shiftStart: '09:30',
  shiftEnd: '18:30',
  autoPunchOutAt: '21:00',
  selfieRequiredOnPunchIn: true,
  selfieRequiredOnPunchOut: false,
  visitRadiusM: 100,
  minSupportedVersionCode: 1,
  mockPackageList: [],
  consentVersion: '1',
  noSignalMinutes: 15,
  stopRadiusM: 100,
  minStopMinutes: 5,
  retentionMonths: 12,
  blockRiskyDevices: false,
  distanceMode: 'GPS',
  mapProvider: 'OSM',
};

export const MOBILE_CONFIG_KEYS = [
  'trackingIntervalSec', 'stationaryIntervalSec', 'minDisplacementM', 'uploadIntervalSec', 'maxBatchSize', 'maxAccuracyM',
  'shiftStart', 'shiftEnd', 'autoPunchOutAt', 'selfieRequiredOnPunchOut', 'visitRadiusM', 'minSupportedVersionCode',
  'mockPackageList', 'consentVersion',
] as const satisfies readonly SettingKey[];
