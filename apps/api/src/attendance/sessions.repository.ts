import { Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { parseJson, sid } from '../common/ids';
import { iso } from '../common/time';

export interface SessionRow {
  id: number;
  company_id: number;
  employee_id: number;
  device_id: string | null;
  client_session_id: string;
  status: string;
  punch_in_at: Date;
  punch_in_received_at: Date;
  punch_in_lat: number;
  punch_in_lng: number;
  punch_in_accuracy_m: number | null;
  punch_in_selfie_id: string | null;
  punch_in_flags: unknown;
  offline_punch_in: number;
  punch_out_at: Date | null;
  punch_out_lat: number | null;
  punch_out_lng: number | null;
  punch_out_accuracy_m: number | null;
  punch_out_selfie_id: string | null;
  punch_out_reason: string | null;
  total_distance_m: number;
  estimated_distance_m: number;
  moving_time_s: number;
  stopped_time_s: number;
  point_count: number;
  gap_count: number;
  jump_count: number;
  flags: unknown;
  last_point_at: Date | null;
  updated_at: Date;
  employee_name?: string;
  employee_code?: string;
}

export const RISK_WEIGHTS: Record<string, number> = {
  MOCK: 40, TIME_TAMPER: 25, JUMP: 10, GAP: 8, FAR_FROM_CLIENT: 10, ROOTED: 15, EMULATOR: 25, DEV_OPTIONS: 5, OUTSIDE_ZONE: 10, OFFLINE_PUNCH: 5, LOW_ACCURACY_PUNCH: 3,
};

export function riskOf(flags: string[], counts: { gaps: number; jumps: number }) {
  const reasons: string[] = [];
  let score = 0;
  for (const f of new Set(flags)) {
    if (RISK_WEIGHTS[f]) {
      score += RISK_WEIGHTS[f];
      reasons.push(f);
    }
  }
  if (counts.gaps) (score += Math.min(counts.gaps, 5) * RISK_WEIGHTS.GAP, reasons.push(`${counts.gaps} gap(s)`));
  if (counts.jumps) (score += Math.min(counts.jumps, 5) * RISK_WEIGHTS.JUMP, reasons.push(`${counts.jumps} jump(s)`));
  return { score: Math.min(score, 100), level: score >= 40 ? 'HIGH' : score >= 15 ? 'MEDIUM' : 'LOW', reasons };
}

@Injectable()
export class SessionsRepository {
  constructor(private readonly db: DbService) {}

  view(s: SessionRow) {
    const punchInFlags = parseJson<string[]>(s.punch_in_flags, []);
    const flags = parseJson<string[]>(s.flags, []);
    return {
      id: String(s.id),
      sessionId: String(s.id),
      employeeId: String(s.employee_id),
      employeeName: s.employee_name ?? undefined,
      employeeCode: s.employee_code ?? undefined,
      clientSessionId: s.client_session_id,
      status: s.status,
      punchInAt: iso(s.punch_in_at),
      punchInLat: s.punch_in_lat,
      punchInLng: s.punch_in_lng,
      punchInAccuracyM: s.punch_in_accuracy_m,
      punchInSelfieId: s.punch_in_selfie_id,
      punchInFlags,
      offlinePunchIn: !!s.offline_punch_in,
      punchOutAt: iso(s.punch_out_at),
      punchOutLat: s.punch_out_lat,
      punchOutLng: s.punch_out_lng,
      punchOutSelfieId: s.punch_out_selfie_id,
      punchOutReason: s.punch_out_reason,
      totalDistanceM: s.total_distance_m,
      estimatedDistanceM: s.estimated_distance_m,
      movingTimeS: s.moving_time_s,
      stoppedTimeS: s.stopped_time_s,
      pointCount: s.point_count,
      gapCount: s.gap_count,
      flags,
      lastPointAt: iso(s.last_point_at),
      risk: riskOf([...punchInFlags, ...flags], { gaps: s.gap_count, jumps: s.jump_count }),
    };
  }

  byId(companyId: number, id: number) {
    return this.db.one<SessionRow>('SELECT s.*, e.name AS employee_name, e.employee_code FROM work_sessions s JOIN employees e ON e.id = s.employee_id WHERE s.id = ? AND s.company_id = ?', [id, companyId]);
  }

  open(companyId: number, employeeId: number) {
    return this.db.one<SessionRow>("SELECT * FROM work_sessions WHERE company_id = ? AND employee_id = ? AND status = 'OPEN' LIMIT 1", [companyId, employeeId]);
  }

  byClientId(companyId: number, clientSessionId: string) {
    return this.db.one<SessionRow>('SELECT * FROM work_sessions WHERE company_id = ? AND client_session_id = ?', [companyId, clientSessionId]);
  }

  forEmployee(companyId: number, employeeId: number, from: Date, to: Date) {
    return this.db.q<SessionRow>('SELECT * FROM work_sessions WHERE company_id = ? AND employee_id = ? AND punch_in_at BETWEEN ? AND ? ORDER BY punch_in_at DESC LIMIT 200', [companyId, employeeId, from, to]);
  }

  async addFlags(id: number, flags: string[]) {
    if (!flags.length) return;
    const row = await this.db.one<{ flags: unknown }>('SELECT flags FROM work_sessions WHERE id = ?', [id]);
    const cur = new Set(parseJson<string[]>(row?.flags, []));
    const before = cur.size;
    flags.forEach((f) => cur.add(f));
    if (cur.size !== before) await this.db.exec('UPDATE work_sessions SET flags = ? WHERE id = ?', [JSON.stringify([...cur]), id]);
  }
}

export { sid };
