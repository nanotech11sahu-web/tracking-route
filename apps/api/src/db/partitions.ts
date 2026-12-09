export interface MonthBound {
  name: string;
  start: Date;
  iso: string;
}

export function monthBound(offset: number, from = new Date()): MonthBound {
  const start = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + offset, 1));
  return {
    start,
    name: 'p' + start.getUTCFullYear() + String(start.getUTCMonth() + 1).padStart(2, '0'),
    iso: start.toISOString().slice(0, 10),
  };
}

export function initialPartitions(from = new Date()): string {
  const parts = [`PARTITION p_before VALUES LESS THAN (TO_DAYS('${monthBound(0, from).iso}'))`];
  for (let i = 0; i <= 2; i++) {
    parts.push(`PARTITION ${monthBound(i, from).name} VALUES LESS THAN (TO_DAYS('${monthBound(i + 1, from).iso}'))`);
  }
  parts.push('PARTITION pmax VALUES LESS THAN MAXVALUE');
  return parts.join(',\n  ');
}

export const PARTITIONED_TABLES = ['location_points', 'device_events'] as const;
