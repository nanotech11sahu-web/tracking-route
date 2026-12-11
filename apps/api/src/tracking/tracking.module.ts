import { Module } from '@nestjs/common';
import { MapsModule } from '../maps/maps.service';
import { AdminAttendanceController } from '../attendance/admin-attendance.controller';
import { AttendanceService } from '../attendance/attendance.service';
import { GeofenceService } from '../attendance/geofence.service';
import { SessionsRepository } from '../attendance/sessions.repository';
import { LiveController } from '../live/live.controller';
import { MobileController } from '../mobile/mobile.controller';
import { IngestionService } from './ingestion.service';
import { RulesService } from './rules.service';
import { SessionProcessor } from './session-processor.service';
import { VisitsService } from '../visits/visits.service';
import { VisitsController } from '../visits/visits.controller';

@Module({
  imports: [MapsModule],
  controllers: [MobileController, AdminAttendanceController, LiveController, VisitsController],
  providers: [VisitsService, SessionsRepository, SessionProcessor, IngestionService, AttendanceService, GeofenceService, RulesService],
  exports: [SessionProcessor, RulesService, SessionsRepository, AttendanceService, VisitsService],
})
export class TrackingModule {}
