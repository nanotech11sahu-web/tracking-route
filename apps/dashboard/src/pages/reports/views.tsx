import { useState } from 'react';
import { Donut } from '@/components/charts';
import { Select } from '@/components/ui';
import { dateTime, dayShort, num } from '@/lib/format';
import { PURPOSES, RESULTS } from '@/lib/visits';
import { Bars, Boxes, BubbleMap, Card, Combo, Data, Filters, FunnelBars, Grid, Heat, Kpi, KpiRow, Lines, NoData, RadarCompare, SimpleTable, WEEKDAYS, dayTick, hourTick } from './kit';

type View = (p: { d: Data; f: Filters; setF: (f: Filters) => void }) => React.ReactNode;

const G = 'var(--moving)', Y = 'var(--warn)', R = 'var(--crit)', A = 'var(--accent)', N = 'var(--offline)';
const rl = (r: string) => (r === 'OPEN' ? 'Still open' : RESULTS[r] ?? r);
const pl = (p: string) => PURPOSES[p] ?? p;
const HOURS = Array.from({ length: 14 }, (_, i) => i + 7);
const donut = (rows: Array<{ name: string; value: number }>) => (rows.some((r) => r.value > 0) ? <Donut data={rows.filter((r) => r.value > 0)} /> : <NoData />);
const monthTick = (m: string) => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
const heatOf = (rows: Data[], key: string) => {
  const m = new Map(rows.map((r) => [`${r.weekday}:${r.hour}`, r[key] as number]));
  return (wd: string | number, h: string | number) => m.get(`${WEEKDAYS.indexOf(String(wd))}:${h}`) ?? 0;
};

const Overview: View = ({ d }) => {
  const c = d.kpis.current, p = d.kpis.previous;
  return (
    <>
      <KpiRow>
        <Kpi label="Visits" value={c.visits} prev={p.visits} />
        <Kpi label="Orders" value={c.orders} prev={p.orders} />
        <Kpi label="Conversion" value={c.conversion} prev={p.conversion} unit="%" format={(n) => n.toFixed(1)} />
        <Kpi label="Distance" value={c.km} prev={p.km} unit=" km" />
        <Kpi label="Staff who worked" value={c.staff} prev={p.staff} />
        <Kpi label="Overdue follow-ups" value={c.overdueFollowUps} />
        <Kpi label="Open alerts" value={c.openAlerts} />
      </KpiRow>
      <Grid>
        <Card title="Visits and orders per day" tall><Lines data={d.daily} x="date" xFmt={dayTick} area series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} /></Card>
        <Card title="Month by month" caption="Last six months"><Bars data={d.monthly} x="month" xFmt={monthTick} series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }, { key: 'shops', name: 'Shops added' }]} /></Card>
        <Card title="Today against a normal day" caption="Visits by hour, compared with the average of the last two weeks"><Lines data={d.todayByHour} x="hour" xFmt={hourTick} series={[{ key: 'today', name: 'Today' }, { key: 'usual', name: 'Usual', color: N }]} /></Card>
        <Card title="Team comparison"><Bars data={d.byTeam} x="name" series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} /></Card>
        <Card title="Manager comparison"><Bars data={d.byManager} x="name" series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} /></Card>
        <Card title="Staff working per day"><Bars data={d.daily} x="date" xFmt={dayTick} series={[{ key: 'staff', name: 'Staff' }]} /></Card>
        <Card title="Distance per day (km)"><Lines data={d.daily} x="date" xFmt={dayTick} series={[{ key: 'km', name: 'km' }]} /></Card>
      </Grid>
    </>
  );
};

const Funnel: View = ({ d, f, setF }) => {
  const results = Object.keys(RESULTS);
  const pr = new Map((d.purposeResult as Data[]).map((r) => [`${r.purpose}:${r.result}`, r.value as number]));
  const flow = new Map((d.resultChange as Data[]).map((r) => [`${r.from}:${r.to}`, r.value as number]));
  const rate = [{ key: 'rate', name: 'Conversion %' }];
  return (
    <>
      <Grid>
        <Card title="Visit funnel" caption="The percentage is measured against the step above"><FunnelBars steps={d.funnel} /></Card>
        <Card title="Result mix">{donut((d.resultMix as Data[]).map((r) => ({ name: rl(r.result), value: r.value })))}</Card>
        <Card title="Weekly trend" caption="Visits, orders and conversion %" tall><Combo data={d.weekly} x="week" xFmt={dayTick} bars={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} line={{ key: 'rate', name: 'Conversion %', color: Y }} /></Card>
        <Card title="Conversion % by employee" caption="Click a bar to filter the page to that person"><Bars data={d.byEmployee} x="name" horizontal unit="%" series={rate} onBar={(r) => setF({ ...f, employeeId: String(r.id) })} /></Card>
        <Card title="Conversion % by team"><Bars data={d.byTeam} x="name" horizontal unit="%" series={rate} /></Card>
        <Card title="Conversion % by city"><Bars data={d.byCity} x="name" horizontal unit="%" series={rate} /></Card>
        <Card title="Conversion % by category"><Bars data={d.byCategory} x="name" horizontal unit="%" series={rate} /></Card>
        <Card title="Purpose against result" tall>
          <Heat rows={Object.keys(PURPOSES)} cols={results} rowLabel={(r) => pl(String(r))} colLabel={(c) => rl(String(c))} value={(r, c) => pr.get(`${r}:${c}`) ?? 0} cell={70} />
        </Card>
        <Card title="Visits needed to get the first order"><Bars data={d.visitsToWin} x="label" series={[{ key: 'value', name: 'Shops' }]} /></Card>
        <Card title="Days from first visit to first order"><Bars data={d.daysToWin} x="label" series={[{ key: 'value', name: 'Shops' }]} /></Card>
        <Card title="Lost visits by employee" tall><Bars data={d.lost} x="name" stacked series={[{ key: 'notInterested', name: 'Not interested', color: R }, { key: 'ownerAway', name: 'Owner away', color: Y }, { key: 'closed', name: 'Shop closed', color: N }]} /></Card>
        <Card title="What happens on the next visit" caption="Rows are one visit's result, columns are the following visit at the same shop" tall>
          <Heat rows={results} cols={results} rowLabel={(r) => rl(String(r))} colLabel={(c) => rl(String(c))} value={(r, c) => flow.get(`${r}:${c}`) ?? 0} cell={70} />
        </Card>
        <Card title="Visits and orders by hour"><Bars data={d.byHour} x="hour" xFmt={hourTick} series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} /></Card>
        <Card title="Orders by weekday and hour"><Heat rows={WEEKDAYS} cols={HOURS} colLabel={(h) => hourTick(h)} value={heatOf(d.heat, 'orders')} cell={20} /></Card>
      </Grid>
    </>
  );
};

const AXES = [{ key: 'attendance', label: 'Attendance' }, { key: 'activity', label: 'Visits/day' }, { key: 'conversion', label: 'Conversion' }, { key: 'followUps', label: 'Follow-ups' }, { key: 'efficiency', label: 'Visits/km' }];

const Performance: View = ({ d, f, setF }) => {
  const [pick, setPick] = useState('');
  const sc = d.scorecard as Data[];
  if (!sc.length) return <NoData />;
  const who = sc.find((r) => r.id === pick) ?? sc[0];
  const top = sc.slice(0, 5), bottom = sc.slice(-5).reverse();
  return (
    <>
      <Grid>
        <Card title="Score ranking" caption="Average of attendance, visits per day, conversion, follow-ups and visits per km (0 to 100). Click to filter."><Bars data={sc} x="name" horizontal series={[{ key: 'score', name: 'Score' }]} onBar={(r) => setF({ ...f, employeeId: String(r.id) })} /></Card>
        <Card title="One person against the team average">
          <Select value={who.id} onChange={(e) => setPick(e.target.value)} aria-label="Person" className="mb-2 h-9 w-auto">{sc.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
          <RadarCompare axes={AXES} a={who.radar} b={d.teamAverage} aName={who.name} bName="Team average" />
        </Card>
        <Card title="Top 5"><Bars data={top} x="name" horizontal series={[{ key: 'score', name: 'Score', color: G }]} /></Card>
        <Card title="Bottom 5"><Bars data={bottom} x="name" horizontal series={[{ key: 'score', name: 'Score', color: R }]} /></Card>
        <Card title="Visits and orders" tall><Bars data={sc} x="name" series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} /></Card>
        <Card title="Change in visits against the previous period" tall><Bars data={d.change} x="name" series={[{ key: 'previous', name: 'Previous', color: N }, { key: 'current', name: 'Now' }]} /></Card>
        <Card title="Conversion % now and before" tall><Bars data={d.change} x="name" unit="%" series={[{ key: 'previousRate', name: 'Previous', color: N }, { key: 'currentRate', name: 'Now', color: G }]} /></Card>
        <Card title="Consistency" caption="How much each person's daily visit count varies" tall><Boxes rows={(d.consistency as Array<{ name: string; min: number; q1: number; median: number; q3: number; max: number; count: number }>).filter((r) => r.count > 0)} unit="visits a day" /></Card>
        <Card title="Attendance %"><Bars data={sc} x="name" horizontal unit="%" series={[{ key: 'attendance', name: 'Attendance' }]} /></Card>
        <Card title="Average visit length (minutes)"><Bars data={sc} x="name" horizontal series={[{ key: 'avgVisitMin', name: 'Minutes' }]} /></Card>
        <Card title="Shops added from the app"><Bars data={d.shopsAdded} x="name" horizontal series={[{ key: 'value', name: 'Shops' }]} /></Card>
        <Card title="First three months of each person" caption="Visits in month 1, 2 and 3 since their first visit"><Bars data={d.rampUp} x="name" series={[{ key: 'month1', name: 'Month 1' }, { key: 'month2', name: 'Month 2' }, { key: 'month3', name: 'Month 3' }]} /></Card>
        <Card title="Scorecard" tall>
          <SimpleTable headers={['Employee', 'Score', 'Days', 'Visits', 'Orders', 'Conversion', 'Visits/day', 'km', 'Follow-ups done']} rows={sc.map((r) => [r.name, r.score, `${r.days}/${r.workDays}`, r.visits, r.orders, r.rate + '%', r.visitsPerDay, r.km, `${r.followUpDone}/${r.followUpDue}`])} />
        </Card>
      </Grid>
    </>
  );
};

const Followups: View = ({ d }) => (
  <Grid>
    <Card title="Follow-ups due in this period">{donut(d.status)}</Card>
    <Card title="Open pipeline" caption={`${num(d.pipelineTotal)} shops are interested but have not ordered yet, by days since the last visit`}><Bars data={d.pipelineAge} x="label" series={[{ key: 'value', name: 'Shops' }]} /></Card>
    <Card title="Follow-up compliance by employee" tall><Bars data={d.byEmployee} x="name" stacked series={[{ key: 'onTime', name: 'On time', color: G }, { key: 'late', name: 'Late', color: Y }, { key: 'missed', name: 'Missed', color: R }, { key: 'pending', name: 'Pending', color: N }]} /></Card>
    <Card title="Overdue by age"><Bars data={d.overdueAge} x="label" series={[{ key: 'value', name: 'Follow-ups', color: R }]} /></Card>
    <Card title="Overdue by employee"><Bars data={d.overdueByEmployee} x="name" horizontal series={[{ key: 'value', name: 'Overdue', color: R }]} /></Card>
    <Card title="Coming up in the next 30 days" tall><Bars data={d.upcoming} x="date" xFmt={dayTick} series={[{ key: 'value', name: 'Follow-ups' }]} /></Card>
    <Card title="Overdue follow-ups" tall><SimpleTable empty="No overdue follow-ups." headers={['Shop', 'City', 'Employee', 'Due on', 'Days overdue']} rows={(d.overdueList as Data[]).map((r) => [r.shop, r.city ?? '—', r.employee, dayShort(r.dueOn + 'T12:00:00+05:30'), r.daysOverdue])} /></Card>
  </Grid>
);

const Coverage: View = ({ d }) => {
  const rate = [{ key: 'rate', name: 'Visited %' }];
  return (
    <>
      <KpiRow>
        <Kpi label="Active shops" value={d.totals.shops} />
        <Kpi label="Visited in period" value={d.totals.visited} />
        <Kpi label="Coverage" value={d.totals.shops ? (d.totals.visited / d.totals.shops) * 100 : 0} unit="%" format={(n) => n.toFixed(1)} />
        <Kpi label="Never visited" value={d.totals.never} />
      </KpiRow>
      <Grid>
        <Card title="When were shops last visited?">{donut((d.neglected as Data[]).map((r) => ({ name: r.label, value: r.value })))}</Card>
        <Card title="Where visits happen" caption="Each bubble is a spot; bigger means more visits"><BubbleMap points={d.spread} /></Card>
        <Card title="Coverage % by city"><Bars data={d.byCity} x="name" horizontal unit="%" series={rate} /></Card>
        <Card title="Coverage % by category"><Bars data={d.byCategoryCoverage} x="name" horizontal unit="%" series={rate} /></Card>
        <Card title="Coverage % by pincode"><Bars data={d.byPincode} x="name" horizontal unit="%" series={rate} /></Card>
        <Card title="Shops and visited shops by city"><Bars data={d.byCity} x="name" series={[{ key: 'shops', name: 'Shops', color: N }, { key: 'visited', name: 'Visited' }]} /></Card>
        <Card title="Visits and orders by category" tall><Bars data={d.categoryPerformance} x="name" series={[{ key: 'visits', name: 'Visits' }, { key: 'orders', name: 'Orders', color: G }]} /></Card>
        <Card title="Shops added per week" tall><Bars data={d.addedTrend} x="week" xFmt={dayTick} stacked series={[{ key: 'app', name: 'App' }, { key: 'excel', name: 'Excel' }, { key: 'dashboard', name: 'Dashboard' }]} /></Card>
        <Card title="Visits per shop"><Bars data={d.visitsPerShop} x="label" series={[{ key: 'value', name: 'Shops' }]} /></Card>
        <Card title="Days between visits to the same shop"><Bars data={d.repeatGap} x="label" series={[{ key: 'value', name: 'Repeat visits' }]} /></Card>
        <Card title="Many visits, no order" caption="Shops with four or more visits"><Bars data={d.overVisited} x="name" horizontal series={[{ key: 'value', name: 'Visits', color: R }]} /></Card>
        <Card title="Visited by more than one person" caption={`${num(d.overlap.shops)} shops in this period`}><Bars data={d.overlap.top} x="name" horizontal series={[{ key: 'value', name: 'People' }]} /></Card>
        <Card title="Never visited (newest first)" tall><SimpleTable empty="Every shop has been visited." headers={['Shop', 'City', 'Category']} rows={(d.neverVisited as Data[]).map((r) => [r.shop, r.city ?? '—', r.category ?? '—'])} /></Card>
      </Grid>
    </>
  );
};

const Time: View = ({ d }) => (
  <Grid>
    <Card title="Where the day goes (hours)" tall><Bars data={d.daySplit} x="name" stacked series={[{ key: 'atShops', name: 'At shops', color: G }, { key: 'travelling', name: 'Travelling', color: A }, { key: 'idle', name: 'Stopped, not visiting', color: Y }, { key: 'noSignal', name: 'No signal', color: N }]} /></Card>
    <Card title="Selling time share" caption="Time at shops as a share of shop time plus travel time"><Bars data={d.daySplit} x="name" horizontal unit="%" series={[{ key: 'sellingShare', name: 'Selling' }]} /></Card>
    <Card title="Visits per hour on duty"><Bars data={d.daySplit} x="name" horizontal series={[{ key: 'visitsPerHour', name: 'Visits an hour' }]} /></Card>
    <Card title="Busiest hours" tall><Heat rows={WEEKDAYS} cols={HOURS} colLabel={(h) => hourTick(h)} value={heatOf(d.heat, 'visits')} /></Card>
    <Card title="Visit length by person" tall><Boxes rows={d.durationBoxes} unit="minutes" /></Card>
    <Card title="Average visit length by purpose (min)"><Bars data={(d.durationByPurpose as Data[]).map((r) => ({ ...r, name: pl(r.name) }))} x="name" horizontal series={[{ key: 'value', name: 'Minutes' }]} /></Card>
    <Card title="Average visit length by result (min)"><Bars data={(d.durationByResult as Data[]).map((r) => ({ ...r, name: rl(r.name) }))} x="name" horizontal series={[{ key: 'value', name: 'Minutes' }]} /></Card>
    <Card title="Punch-in to first visit (min)" caption="Average delay before the first shop of the day"><Bars data={d.startGap} x="name" horizontal series={[{ key: 'value', name: 'Minutes', color: Y }]} /></Card>
    <Card title="Last visit to punch-out (min)"><Bars data={d.endGap} x="name" horizontal series={[{ key: 'value', name: 'Minutes', color: Y }]} /></Card>
    <Card title="Long stops with no visit" caption={`${num(d.idleStops.total)} stops of 20 minutes or more`}><Bars data={d.idleStops.byEmployee} x="name" horizontal series={[{ key: 'value', name: 'Stops', color: R }]} /></Card>
    <Card title="Moving and stopped hours per day"><Bars data={d.moveTrend} x="date" xFmt={dayTick} stacked series={[{ key: 'moving', name: 'Moving' }, { key: 'stopped', name: 'Stopped', color: Y }]} /></Card>
    <Card title="Longest idle stops" tall><SimpleTable empty="No long idle stops." headers={['Employee', 'When', 'Minutes', 'Where']} rows={(d.idleStops.list as Data[]).map((r) => [r.employee, dateTime(r.at), r.minutes, r.address ?? '—'])} /></Card>
  </Grid>
);

const Travel: View = ({ d }) => (
  <Grid>
    <Card title="Distance per day (km)" tall><Lines data={d.daily} x="date" xFmt={dayTick} area series={[{ key: 'km', name: 'Total km' }, { key: 'estimatedKm', name: 'Estimated in gaps', color: Y }]} /></Card>
    <Card title="Recorded and estimated km by person" tall><Bars data={d.byEmployee} x="name" stacked series={[{ key: 'recordedKm', name: 'Recorded' }, { key: 'estimatedKm', name: 'Estimated', color: Y }]} /></Card>
    <Card title="Distance by person (km)"><Bars data={[...(d.byEmployee as Data[])].sort((a, b) => b.km - a.km)} x="name" horizontal series={[{ key: 'km', name: 'km' }]} /></Card>
    <Card title="km per visit" caption="Lower means a tighter route"><Bars data={(d.byEmployee as Data[]).filter((r) => r.visits > 0)} x="name" horizontal series={[{ key: 'kmPerVisit', name: 'km a visit' }]} /></Card>
    <Card title="Speed while tracked" caption="Last 14 days of the period" tall><Bars data={d.speed} x="label" series={[{ key: 'value', name: 'GPS points' }]} /></Card>
    <Card title="Monthly km statement" tall><SimpleTable headers={['Employee', 'Code', ...(d.statement.months as string[]).map(monthTick)]} rows={(d.statement.rows as Data[]).map((r) => [r.name, r.code, ...r.km])} empty="No distance recorded." /></Card>
  </Grid>
);

const ATT: Record<string, { c: string; l: string; s: string }> = {
  PRESENT: { c: G, l: 'Present', s: 'P' }, LATE: { c: Y, l: 'Late', s: 'L' }, HALF_DAY: { c: '#f47230', l: 'Half day', s: 'H' }, ABSENT: { c: R, l: 'Absent', s: 'A' },
  WEEK_OFF: { c: 'var(--line)', l: 'Week off', s: '' }, AUTO_PUNCH_OUT: { c: '#6a4ce2', l: 'Auto punch-out', s: 'X' }, ON_DUTY: { c: A, l: 'On duty', s: 'D' }, UPCOMING: { c: 'transparent', l: 'Upcoming', s: '' },
};

const Attendance: View = ({ d }) => {
  const days: string[] = d.calendar.days;
  return (
    <Grid>
      <Card title="Attendance calendar" tall>
        <div className="mb-3 flex flex-wrap gap-3 text-xs text-ink-2">{Object.values(ATT).filter((a) => a.l !== 'Upcoming').map((a) => <span key={a.l} className="flex items-center gap-1"><span className="size-3 rounded-sm" style={{ background: a.c }} />{a.l}</span>)}</div>
        <div className="max-h-96 overflow-auto">
          <table className="text-[11px]">
            <thead><tr><th />{days.map((x) => <th key={x} className="px-px font-normal text-ink-3">{x.slice(8)}</th>)}</tr></thead>
            <tbody>
              {(d.calendar.rows as Data[]).map((r) => (
                <tr key={r.code}>
                  <td className="max-w-36 truncate pr-2 text-right whitespace-nowrap">{r.name}</td>
                  {(r.status as string[]).map((s, i) => <td key={i} className="p-px"><span title={`${r.name} · ${days[i]} · ${ATT[s]?.l}`} className="grid size-5 place-items-center rounded-sm text-[10px] text-white" style={{ background: ATT[s]?.c }}>{ATT[s]?.s}</span></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Daily attendance" tall><Bars data={d.perDay} x="date" xFmt={dayTick} stacked series={[{ key: 'present', name: 'Present', color: G }, { key: 'half', name: 'Half day', color: '#f47230' }, { key: 'auto', name: 'Auto punch-out', color: '#6a4ce2' }, { key: 'absent', name: 'Absent', color: R }]} /></Card>
      <Card title="Late marks (% of present)"><Lines data={d.perDay} x="date" xFmt={dayTick} unit="%" series={[{ key: 'lateRate', name: 'Late', color: Y }]} /></Card>
      <Card title="Punch-in time spread"><Bars data={d.punchInSpread} x="label" series={[{ key: 'value', name: 'Punch-ins' }]} /></Card>
      <Card title="Average hours against shift" tall><Bars data={d.perEmployee} x="name" series={[{ key: 'shiftHours', name: 'Shift', color: N }, { key: 'avgHours', name: 'Worked' }]} /></Card>
      <Card title="Overtime (+) and short hours (−)" tall><Bars data={d.perEmployee} x="name" series={[{ key: 'diff', name: 'Hours a day' }]} colors={(r) => (r.diff >= 0 ? 'var(--moving)' : 'var(--crit)')} /></Card>
      <Card title="Late and absent days"><Bars data={d.payroll} x="name" horizontal stacked series={[{ key: 'late', name: 'Late', color: Y }, { key: 'absent', name: 'Absent', color: R }, { key: 'halfDay', name: 'Half day', color: '#f47230' }]} /></Card>
      <Card title="Punch-in exceptions"><Bars data={d.perEmployee} x="name" horizontal stacked series={[{ key: 'offline', name: 'Offline', color: N }, { key: 'outsideZone', name: 'Outside zone', color: R }, { key: 'autoPunchOut', name: 'Auto punch-out', color: '#6a4ce2' }, { key: 'weekOffWork', name: 'Worked on week off', color: Y }]} /></Card>
      <Card title="Payroll summary" tall><SimpleTable headers={['Employee', 'Code', 'Present', 'Late', 'Half day', 'Absent', 'Auto punch-out']} rows={(d.payroll as Data[]).map((r) => [r.name, r.code, r.present, r.late, r.halfDay, r.absent, r.autoPunchOut])} /></Card>
    </Grid>
  );
};

const System: View = ({ d }) => (
  <Grid>
    <Card title="Employees by last app login">{donut(d.employeeLogins)}</Card>
    <Card title="App versions in use">{donut(d.appVersions)}</Card>
    <Card title="Changes per day" tall><Bars data={d.adminByDay} x="date" xFmt={dayTick} series={[{ key: 'value', name: 'Changes' }]} /></Card>
    <Card title="Most common actions"><Bars data={d.adminActions} x="name" horizontal series={[{ key: 'value', name: 'Times' }]} /></Card>
    <Card title="Who made changes"><Bars data={d.adminActors} x="name" horizontal series={[{ key: 'value', name: 'Changes' }]} /></Card>
    <Card title="Map usage per month"><Bars data={d.mapsUsage} x="month" xFmt={monthTick} series={[{ key: 'calls', name: 'Map calls' }]} /></Card>
    <Card title="Excel imports"><Bars data={d.imports} x="file" series={[{ key: 'created', name: 'Added', color: G }, { key: 'skipped', name: 'Skipped', color: Y }]} stacked /></Card>
    <Card title="Admin logins" tall><SimpleTable headers={['Name', 'Role', 'Last login']} rows={(d.admins as Data[]).map((r) => [r.name, String(r.role).replace('_', ' ').toLowerCase(), r.lastLoginAt ? dateTime(r.lastLoginAt) : 'Never'])} /></Card>
  </Grid>
);

export const VIEWS: Record<string, View> = { overview: Overview, funnel: Funnel, performance: Performance, followups: Followups, coverage: Coverage, time: Time, travel: Travel, attendance: Attendance, system: System };
