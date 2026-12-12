import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { CalendarDays, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { duration, istToday, km, time } from '@/lib/format';
import { Button, cx, Empty, ErrorState, IconButton, Page, PageHeader, Select, Skeleton, Tip } from '@/components/ui';
import { Pagination, usePaging } from '@/components/Pagination';
import { useLive } from '@/stores/live';

interface Cell { date: string; status: string; firstIn: string | null; lastOut: string | null; onDutyS: number; distanceM: number }
interface Row { employeeId: string; employeeCode: string; name: string; team: string | null; days: Cell[]; totals: { present: number; late: number; halfDay: number; absent: number; autoPunchOut: number; distanceM: number } }

const CELL: Record<string, { bg: string; letter: string; label: string }> = {
  PRESENT: { bg: 'color-mix(in srgb, var(--moving) 70%, transparent)', letter: 'P', label: 'Present' },
  ON_DUTY: { bg: 'color-mix(in srgb, var(--accent) 70%, transparent)', letter: 'P', label: 'On duty now' },
  LATE: { bg: 'color-mix(in srgb, var(--warn) 80%, transparent)', letter: 'L', label: 'Late' },
  HALF_DAY: { bg: 'color-mix(in srgb, #f18a59 75%, transparent)', letter: 'H', label: 'Half day' },
  AUTO_PUNCH_OUT: { bg: 'color-mix(in srgb, var(--stopped) 60%, transparent)', letter: 'A', label: 'Auto punch-out' },
  ABSENT: { bg: 'color-mix(in srgb, var(--crit) 22%, transparent)', letter: 'X', label: 'Absent' },
  WEEK_OFF: { bg: 'var(--line)', letter: '', label: 'Week off' },
  UPCOMING: { bg: 'transparent', letter: '', label: 'Upcoming' },
};

const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};

export function AttendancePage() {
  const [month, setMonth] = useState(istToday().slice(0, 7));
  const [team, setTeam] = useState('');
  const live = useLive((s) => s.employees);
  const teams = [...new Set(Object.values(live).map((e) => e.team).filter(Boolean))] as string[];
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['attendance', month, team], queryFn: () => api.get<{ days: string[]; rows: Row[] }>('/admin/attendance' + qs({ month, team })) });
  const pg = usePaging([month, team]);
  const allRows = q.data?.rows ?? [];
  const shownRows = allRows.slice((pg.page - 1) * pg.size, pg.page * pg.size);
  const label = new Date(month + '-15T00:00:00Z').toLocaleString('en-IN', { month: 'long', year: 'numeric' });

  const exportIt = async () => {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const to = month === istToday().slice(0, 7) ? istToday() : `${month}-${String(last).padStart(2, '0')}`;
    try {
      const r = await api.download('/admin/reports/attendance/export' + qs({ from: `${month}-01`, to, team, format: 'xlsx' }));
      if (r.queued) toast.info('Export started', { description: 'You will be told here when the file is ready.' });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Page wide>
      <PageHeader title="Attendance" description="Who worked each day of the month. Hover a day for punch times; select a name to open their history." actions={<Button onClick={() => void exportIt()}><Download className="size-4" /> Export Excel</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border border-line bg-raised">
          <IconButton label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft className="size-4" /></IconButton>
          <span className="min-w-36 text-center text-sm font-medium">{label}</span>
          <IconButton label="Next month" disabled={month >= istToday().slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))} className="disabled:opacity-40"><ChevronRight className="size-4" /></IconButton>
        </div>
        <Select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team" className="h-9 w-auto"><option value="">All teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</Select>
        <div className="ml-auto flex flex-wrap gap-3 text-xs text-ink-2">
          {['PRESENT', 'LATE', 'HALF_DAY', 'AUTO_PUNCH_OUT', 'ABSENT', 'WEEK_OFF'].map((k) => (
            <span key={k} className="flex items-center gap-1.5"><span className="grid size-4 place-items-center rounded text-[9px] font-bold" style={{ background: CELL[k].bg }}>{CELL[k].letter}</span>{CELL[k].label}</span>
          ))}
        </div>
      </div>
      {q.isError ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : (
        <div className="panel overflow-auto">
          {q.isLoading ? <div className="p-4"><Skeleton className="h-96" /></div> : !q.data?.rows.length ? <Empty icon={CalendarDays} title="No employees to show" body="Add employees, or choose another team." /> : (
            <table className="border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-surface">
                <tr>
                  <th scope="col" className="sticky left-0 z-20 min-w-48 border-b border-line bg-surface px-4 py-2 text-left font-medium text-ink-3">Employee</th>
                  {q.data.days.map((d) => {
                    const wk = new Date(d + 'T12:00:00+05:30').getUTCDay();
                    return <th key={d} scope="col" className={cx('border-b border-line px-0.5 py-2 text-center font-medium', wk === 0 ? 'text-crit' : 'text-ink-3', d === istToday() && 'text-accent')}><div>{d.slice(8)}</div><div className="text-[10px] font-normal">{'SMTWTFS'[wk]}</div></th>;
                  })}
                  {['Present', 'Late', 'Absent', 'Km'].map((h) => <th key={h} scope="col" className="border-b border-l border-line px-3 py-2 text-right font-medium text-ink-3">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => (
                  <tr key={r.employeeId} className="group border-b border-line last:border-0">
                    <th scope="row" className="sticky left-0 z-10 bg-raised px-4 py-1.5 text-left font-normal group-hover:bg-surface">
                      <button onClick={() => void navigate({ to: '/employees/$id', params: { id: r.employeeId } })} className="cursor-pointer text-left hover:underline">
                        <span className="block text-sm font-medium text-ink">{r.name}</span>
                        <span className="text-ink-3">{r.employeeCode}</span>
                      </button>
                    </th>
                    {r.days.map((c) => {
                      const s = CELL[c.status] ?? CELL.UPCOMING;
                      return (
                        <td key={c.date} className="p-0.5">
                          <Tip label={`${c.date}: ${s.label}${c.firstIn ? `, ${time(c.firstIn)} to ${c.lastOut ? time(c.lastOut) : 'now'}, ${duration(c.onDutyS)}, ${km(c.distanceM)}` : ''}`}>
                            <span tabIndex={0} aria-label={`${r.name} ${c.date} ${s.label}`} className="grid size-7 place-items-center rounded font-bold text-ink transition-transform duration-150 hover:scale-110" style={{ background: s.bg }}>{s.letter}</span>
                          </Tip>
                        </td>
                      );
                    })}
                    <td className="border-l border-line px-3 text-right font-semibold">{r.totals.present}</td>
                    <td className="px-3 text-right">{r.totals.late}</td>
                    <td className={cx('px-3 text-right', r.totals.absent > 0 && 'text-crit')}>{r.totals.absent}</td>
                    <td className="px-3 text-right">{(r.totals.distanceM / 1000).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {allRows.length > 25 && <div className="panel mt-3 px-4 py-2.5"><Pagination page={pg.page} pageSize={pg.size} total={allRows.length} onPage={pg.setPage} onPageSize={pg.setSize} unit="employees" /></div>}
      <p className="mt-2 text-xs text-ink-3">Late means punching in more than 15 minutes after shift start. Half day means under 4 hours on duty. Auto punch-out means the shift-end job closed the session.</p>
    </Page>
  );
}
