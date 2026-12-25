import type { DbService } from '../db/db.service';

export interface Tier {
  id: string;
  name: string;
  pricePerUser: number;
  minUsers: number;
  /** Null for the top tier. */
  maxUsers: number | null;
}

/** Smallest team first. */
export async function tiers(db: DbService): Promise<Tier[]> {
  const rows = await db.q<{ id: number; name: string; price_inr: number; min_users: number }>('SELECT id, name, price_inr, min_users FROM plans ORDER BY min_users');
  return rows.map((r, i) => ({ id: String(r.id), name: r.name, pricePerUser: Number(r.price_inr), minUsers: Number(r.min_users), maxUsers: rows[i + 1] ? Number(rows[i + 1].min_users) - 1 : null }));
}

export const tierFor = (all: Tier[], users: number): Tier | undefined => [...all].reverse().find((t) => users >= t.minUsers) ?? all[0];
