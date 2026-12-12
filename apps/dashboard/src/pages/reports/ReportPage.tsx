import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, Download } from 'lucide-react';
import { Button, Empty, Page, PageHeader } from '@/components/ui';
import { CATALOG } from './catalog';
import { Body, Data, FilterBar, useReport } from './kit';
import { VIEWS } from './views';

/** Every list and table in the report, one block each, as a CSV file that opens in Excel. */
function toCsv(d: Data) {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s;
  };
  const out: string[] = [];
  const walk = (name: string, v: unknown) => {
    if (Array.isArray(v)) {
      if (!v.length || typeof v[0] !== 'object') return;
      const keys = Object.keys(v[0] as object);
      out.push(name, keys.map(cell).join(','), ...v.map((r) => keys.map((k) => cell((r as Data)[k])).join(',')), '');
    } else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(name ? `${name} ${k}` : k, x));
  };
  walk('', d);
  return '﻿' + out.join('\r\n');
}

function Report({ id, title, about }: { id: string; title: string; about: string }) {
  const { f, setF, q } = useReport(id);
  const View = VIEWS[id];
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(q.data as Data)], { type: 'text/csv;charset=utf-8' }));
    a.download = `pmc-smart-track-${id}-${f.from}-to-${f.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <Page wide>
      <Link to="/reports" className="mb-2 inline-flex items-center gap-1 text-sm text-accent hover:underline"><ArrowLeft className="size-4" />All reports</Link>
      <PageHeader title={title} description={about} actions={<>
        <Button disabled={!q.data} onClick={download}><Download className="size-4" />Export to Excel (CSV)</Button>
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
      </>} />
      <FilterBar f={f} setF={setF} busy={q.isFetching} />
      <Body q={q}>{(d) => <View d={d} f={f} setF={setF} />}</Body>
    </Page>
  );
}

export function ReportDetailPage() {
  const { report } = useParams({ strict: false }) as { report: string };
  const item = CATALOG.find((c) => c.id === report);
  if (!item) return <Page><Empty icon={ArrowLeft} title="No such report" action={<Link to="/reports" className="text-accent">All reports</Link>} /></Page>;
  return <Report key={item.id} id={item.id} title={item.title} about={item.about} />;
}
