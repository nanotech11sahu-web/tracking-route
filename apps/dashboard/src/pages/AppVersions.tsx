import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Copy, FileUp, PackageCheck, Smartphone, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { Badge, Button, Drawer, Empty, Field, Input, Page, PageHeader, Skeleton, Switch, Textarea, cx } from '@/components/ui';

interface Version { id: string; versionCode: number; versionName: string; downloadUrl: string; sha256: string; sizeBytes: number | null; minSupportedCode: number; forceUpdate: boolean; releaseNotes: string | null; createdAt: string }
interface Form { versionCode: string; versionName: string; downloadUrl: string; sha256: string; sizeBytes: number | null; minSupportedCode: string; forceUpdate: boolean; releaseNotes: string; fileName: string }

const mb = (b: number | null) => (b ? (b / 1048576).toFixed(1) + ' MB' : '—');

export function AppVersionsPage() {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['app-versions'], queryFn: () => api.get<Version[]>('/admin/app-versions') });
  const list = q.data ?? [];
  const latest = list[0];
  return (
    <Page>
      <PageHeader title="App versions" description="Publish a new Android build. Phones check on launch and offer the update, or require it if you force it." actions={<Button variant="primary" onClick={() => setOpen(true)}><Upload className="size-4" />Publish version</Button>} />
      {latest && (
        <div className="panel mb-6 flex flex-wrap items-center gap-6 p-5">
          <span className="grid size-12 place-items-center rounded-lg bg-accent-soft text-accent"><Smartphone className="size-6" /></span>
          <div className="flex-1">
            <p className="text-sm text-ink-2">Current version</p>
            <p className="text-2xl font-semibold tracking-tight">{latest.versionName} <span className="text-base font-normal text-ink-3">build {latest.versionCode}</span></p>
          </div>
          <div className="text-sm text-ink-2">Builds older than <b className="text-ink">{latest.minSupportedCode}</b> {latest.forceUpdate ? 'must update' : 'are asked to update'}</div>
        </div>
      )}
      <div className="panel overflow-hidden">
        {q.isLoading ? <div className="p-5"><Skeleton className="h-32" /></div> : list.length === 0 ? (
          <Empty icon={PackageCheck} title="No versions published" body="Publish your first APK so phones can update themselves." action={<Button onClick={() => setOpen(true)}><Upload className="size-4" />Publish version</Button>} />
        ) : (
          <ol className="relative divide-y divide-line">
            {list.map((v, i) => (
              <motion.li key={v.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2, delay: Math.min(i, 8) * 0.03 }} className="grid gap-2 px-5 py-4 sm:grid-cols-[160px_minmax(0,1fr)_auto]">
                <div>
                  <p className="font-semibold">{v.versionName}</p>
                  <p className="text-xs text-ink-3">build {v.versionCode}</p>
                </div>
                <div className="min-w-0">
                  {v.releaseNotes ? <p className="text-sm whitespace-pre-line text-ink-2">{v.releaseNotes}</p> : <p className="text-sm text-ink-3">No release notes</p>}
                  <button onClick={() => { void navigator.clipboard.writeText(v.sha256); toast.success('SHA-256 copied'); }} className="mt-1 flex max-w-full cursor-pointer items-center gap-1 text-xs text-ink-3 hover:text-ink">
                    <Copy className="size-3 shrink-0" /><code className="truncate">{v.sha256}</code>
                  </button>
                </div>
                <div className="flex flex-wrap items-start gap-2 text-xs text-ink-3 sm:flex-col sm:items-end">
                  <span>{dateTime(v.createdAt)}</span>
                  <span>{mb(v.sizeBytes)}</span>
                  <div className="flex gap-1">{i === 0 && <Badge tone="accent">Latest</Badge>}{v.forceUpdate && <Badge tone="warn">Forced</Badge>}</div>
                </div>
              </motion.li>
            ))}
          </ol>
        )}
      </div>
      <Publish open={open} onClose={() => setOpen(false)} latest={latest} />
    </Page>
  );
}

async function sha256Hex(file: File, onProgress: (p: number) => void) {
  onProgress(0.1);
  const buf = await file.arrayBuffer();
  onProgress(0.6);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  onProgress(1);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function Publish({ open, onClose, latest }: { open: boolean; onClose: () => void; latest?: Version }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const init = (): Form => ({ versionCode: latest ? String(latest.versionCode + 1) : '1', versionName: '', downloadUrl: '', sha256: '', sizeBytes: null, minSupportedCode: latest ? String(latest.minSupportedCode) : '1', forceUpdate: false, releaseNotes: '', fileName: '' });
  const [f, setF] = useState<Form>(init);
  const [hashing, setHashing] = useState<number | null>(null);
  const [drag, setDrag] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })); };

  const pick = async (file?: File) => {
    if (!file) return;
    if (!file.name.endsWith('.apk')) return toast.error('Choose an .apk file');
    setHashing(0);
    const sha = await sha256Hex(file, setHashing);
    setF((x) => ({ ...x, sha256: sha, sizeBytes: file.size, fileName: file.name, versionName: x.versionName || (/(\d+\.\d+(\.\d+)?)/.exec(file.name)?.[1] ?? '') }));
    setHashing(null);
  };

  const save = useMutation({
    mutationFn: () => api.post<Version>('/admin/app-versions', {
      versionCode: Number(f.versionCode), versionName: f.versionName.trim(), downloadUrl: f.downloadUrl.trim(), sha256: f.sha256, sizeBytes: f.sizeBytes ?? undefined,
      minSupportedCode: Number(f.minSupportedCode), forceUpdate: f.forceUpdate, releaseNotes: f.releaseNotes.trim() || undefined,
    }),
    onSuccess: (v) => { toast.success(`Version ${v.versionName} published`); void qc.invalidateQueries({ queryKey: ['app-versions'] }); setF(init()); onClose(); },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.length) setErrors(Object.fromEntries(e.details.map((d) => [d.field, d.message])));
      toast.error((e as Error).message);
    },
  });

  const submit = () => {
    const errs: Record<string, string> = {};
    if (!/^[a-f0-9]{64}$/.test(f.sha256)) errs.sha256 = 'Drop the APK above to compute it, or paste the 64-character hash';
    if (!(Number(f.versionCode) > (latest?.versionCode ?? 0))) errs.versionCode = `Must be higher than ${latest?.versionCode ?? 0}`;
    if (!f.versionName.trim()) errs.versionName = 'Like 1.4.0';
    if (!/^https:\/\//.test(f.downloadUrl)) errs.downloadUrl = 'Use an https link where the APK is hosted';
    if (Number(f.minSupportedCode) > Number(f.versionCode)) errs.minSupportedCode = 'Cannot be higher than this build';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title="Publish version" description="The APK stays on your computer. Only its fingerprint and size are sent." width="max-w-lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={save.isPending} onClick={submit}>Publish version</Button></>}>
      <div className="flex flex-col gap-4">
        <button type="button" onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files[0]); }}
          className={cx('relative flex cursor-pointer flex-col items-center gap-2 overflow-hidden rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors duration-150', drag ? 'border-accent bg-accent-soft' : 'border-line-strong hover:border-accent')}>
          <FileUp className="size-6 text-ink-3" />
          {f.fileName ? <><span className="font-medium">{f.fileName}</span><span className="text-xs text-ink-3">{mb(f.sizeBytes)} · fingerprint ready</span></> : <><span className="font-medium">Drop the APK here or click to choose</span><span className="text-xs text-ink-3">We compute its SHA-256 in your browser so phones can verify the download</span></>}
          <AnimatePresence>{hashing !== null && <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: hashing }} exit={{ opacity: 0 }} style={{ originX: 0 }} transition={{ duration: 0.2 }} className="absolute inset-x-0 bottom-0 h-1 bg-accent" />}</AnimatePresence>
        </button>
        <input ref={input} type="file" accept=".apk,application/vnd.android.package-archive" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        <Field label="SHA-256" htmlFor="v-sha" error={errors.sha256}><Input id="v-sha" value={f.sha256} onChange={(e) => set('sha256', e.target.value.trim().toLowerCase())} className="font-mono text-xs" aria-invalid={!!errors.sha256} /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Version name" htmlFor="v-name" error={errors.versionName}><Input id="v-name" value={f.versionName} placeholder="1.4.0" onChange={(e) => set('versionName', e.target.value)} /></Field>
          <Field label="Build number" htmlFor="v-code" error={errors.versionCode} hint="versionCode in the APK"><Input id="v-code" type="number" value={f.versionCode} onChange={(e) => set('versionCode', e.target.value)} /></Field>
        </div>
        <Field label="Download link" htmlFor="v-url" error={errors.downloadUrl} hint="An https link to the APK, for example on Cloudinary, Drive or your server."><Input id="v-url" type="url" value={f.downloadUrl} onChange={(e) => set('downloadUrl', e.target.value)} /></Field>
        <Field label="Oldest build still allowed" htmlFor="v-min" error={errors.minSupportedCode} hint="Phones below this build must update before they can punch in."><Input id="v-min" type="number" value={f.minSupportedCode} onChange={(e) => set('minSupportedCode', e.target.value)} /></Field>
        <label className="flex items-center justify-between gap-4 rounded-md border border-line p-3 text-sm">
          <span><span className="font-medium">Force everyone to update</span><span className="block text-ink-2">The app blocks until this version is installed.</span></span>
          <Switch checked={f.forceUpdate} onChange={(v) => set('forceUpdate', v)} label="Force update" />
        </label>
        <Field label="Release notes" htmlFor="v-notes" hint="Shown to employees in the update prompt."><Textarea id="v-notes" value={f.releaseNotes} maxLength={2000} onChange={(e) => set('releaseNotes', e.target.value)} /></Field>
      </div>
    </Drawer>
  );
}
