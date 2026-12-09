import type { AuthPrincipal } from '../auth/auth.types';

export function scopeClause(who: AuthPrincipal, employeeAlias = 'e'): { sql: string; params: number[] } {
  if (who.role === 'MANAGER') return { sql: `${employeeAlias}.manager_id = ?`, params: [who.id] };
  return { sql: '1=1', params: [] };
}
