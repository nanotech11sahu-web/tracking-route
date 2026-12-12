import { Link } from '@tanstack/react-router';
import { Table2 } from 'lucide-react';
import { Page, PageHeader } from '@/components/ui';
import { CATALOG } from './reports/catalog';

const card = 'panel flex flex-col gap-2 p-5 transition-colors duration-150 hover:border-accent';

export function ReportsPage() {
  return (
    <Page wide>
      <PageHeader title="Reports" description="Pick a report. Each one opens a page of graphs with date, team and employee filters." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CATALOG.map((c) => (
          <Link key={c.id} to="/reports/$report" params={{ report: c.id }} className={card}>
            <c.icon className="size-6 text-accent" aria-hidden />
            <span className="font-semibold">{c.title}</span>
            <span className="text-sm text-ink-2">{c.about}</span>
            <span className="mt-auto text-xs text-ink-3">{c.graphs} graphs and lists</span>
          </Link>
        ))}
        <Link to="/reports/basic" className={card}>
          <Table2 className="size-6 text-accent" aria-hidden />
          <span className="font-semibold">Basic tables</span>
          <span className="text-sm text-ink-2">Daily, attendance, distance and visit tables with CSV and Excel export.</span>
        </Link>
      </div>
    </Page>
  );
}
