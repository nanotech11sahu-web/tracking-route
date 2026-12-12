import { Body, Controller, Get, HttpCode, Injectable, Logger, Module, OnApplicationBootstrap, Optional, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { JobRunner } from '../jobs/job-runner';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { z } from 'zod';
import { BUSINESS_SOURCES, LIMITS, PATTERNS, stripHtml, type BusinessSource } from '@fieldtrack/shared';
import { DbService, Param as P } from '../db/db.service';
import { AppError, isDupError, notFound } from '../common/errors';
import { decodeCursor, encodeCursor, pageLimit, pageNo, parseId, sid } from '../common/ids';
import { iso } from '../common/time';
import { validCoord } from '../common/geo';
import { paged } from '../common/http';
import { AdminOnly, Auth, Dashboard, Meta, Mobile, ReqMeta } from '../auth/decorators';
import type { AdminPrincipal, EmployeePrincipal } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { MapsModule, MapsService } from '../maps/maps.service';
import { parseForm } from '../attendance/attendance.schemas';

/** Accepts "98765 43210", "+91 9876543210", "09876543210" and Excel numbers; returns 10 digits or the input unchanged. */
export function normalizeMobile(v: unknown): string {
  let s = String(v ?? '').replace(/[\s\-().]/g, '');
  if (s.startsWith('+91')) s = s.slice(3);
  else if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
  else if (s.length === 11 && s.startsWith('0')) s = s.slice(1);
  return s;
}

const clean = (v: unknown) => stripHtml(String(v ?? '')).replace(/\s+/g, ' ').trim();
const opt = (max: number) => z.preprocess((v) => (v === null || v === undefined || clean(v) === '' ? undefined : clean(v)), z.string().max(max).optional());
const mobileField = z.preprocess((v) => normalizeMobile(v), z.string().regex(PATTERNS.phone, 'Enter a 10-digit mobile number starting with 6, 7, 8 or 9'));
const nameField = z.preprocess((v) => clean(v), z.string().min(2, 'Business name needs at least 2 letters').max(120));
const pincodeField = z.preprocess((v) => (v === null || v === undefined || clean(v) === '' ? undefined : clean(v)), z.string().regex(PATTERNS.pincode, 'Pincode must be 6 digits').optional());

export const adminBusinessSchema = z
  .object({
    name: nameField,
    contactName: opt(120),
    sameAsName: z.coerce.boolean().optional(),
    mobile: z.preprocess((v) => (v === null || v === undefined || String(v).trim() === '' ? undefined : v), mobileField.optional()),
    address: opt(255),
    city: opt(80),
    pincode: pincodeField,
    category: opt(60),
  })
  .strict();

export const adminBusinessUpdateSchema = adminBusinessSchema.partial().extend({ isActive: z.boolean().optional() }).strict();

/** Added by a field employee standing at the shop: mobile is required, location comes from the phone. */
export const mobileBusinessSchema = z
  .object({
    name: nameField,
    contactName: opt(120),
    sameAsName: z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean()).optional(),
    mobile: mobileField,
    address: opt(255),
    category: opt(60),
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
  })
  .strict()
  .refine((v) => v.sameAsName || !!v.contactName, { message: 'Enter the contact name or tick "Same as business name"', path: ['contactName'] });

export interface BusinessRow {
  id: number;
  company_id: number;
  name: string;
  contact_name: string | null;
  mobile: string | null;
  address: string | null;
  city: string | null;
  pincode: string | null;
  category: string | null;
  lat: number | null;
  lng: number | null;
  source: BusinessSource;
  created_by_employee_id: number | null;
  created_by_user_id: number | null;
  created_by_name?: string | null;
  is_active: number;
  visit_count?: number;
  last_visit_at?: Date | null;
  created_at: Date;
}

/** Columns of the Excel template, in order. The header text is what admins see; `key` is what the importer reads. */
const TEMPLATE = [
  { key: 'name', header: 'Business Name', width: 32, note: 'Required. The shop or company name.' },
  { key: 'contactName', header: 'Contact Name', width: 24, note: 'Owner or contact person. Leave blank if it is the same as the business name.' },
  { key: 'mobile', header: 'Mobile', width: 16, note: '10-digit mobile number. Must be unique: a number already saved is skipped.' },
  { key: 'address', header: 'Address', width: 40, note: 'Shop number, building, street, area.' },
  { key: 'city', header: 'City', width: 16, note: 'Optional.' },
  { key: 'pincode', header: 'Pincode', width: 10, note: 'Optional. 6 digits.' },
  { key: 'category', header: 'Category', width: 18, note: 'Optional. For example: Retail, Wholesale, Pharmacy.' },
] as const;

const headerKey = (h: string) => h.toLowerCase().replace(/\(.*?\)|\*/g, '').replace(/[^a-z]/g, '');
const HEADER_ALIASES: Record<string, string> = {
  businessname: 'name', name: 'name', shopname: 'name', companyname: 'name', firmname: 'name',
  contactname: 'contactName', ownername: 'contactName', contact: 'contactName', owner: 'contactName', contactperson: 'contactName',
  mobile: 'mobile', mobilenumber: 'mobile', mobileno: 'mobile', phone: 'mobile', phonenumber: 'mobile',
  address: 'address', city: 'city', pincode: 'pincode', pin: 'pincode', category: 'category', type: 'category',
};

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'string' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('text' in v) return String(v.text);
    if ('result' in v) return v.result === undefined || v.result === null ? '' : String(v.result);
  }
  return String(v);
}

export interface ImportResult {
  skipped: Array<{ row: number; name: string; reason: string }>;
}

const IMPORT_BATCH = 200;

interface ImportRow {
  id: number;
  file_name: string;
  status: string;
  total_rows: number;
  processed_rows: number;
  created_count: number;
  skipped: unknown;
  error: string | null;
  created_at: Date;
  finished_at: Date | null;
}

/** Removes cell notes and their drawings from an .xlsx so the reader can open files written by other tools. */
async function stripNotes(file: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(file);
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/(comments\d*\.xml|threadedComments\/|persons\/|drawings\/vmlDrawing)/.test(name)) zip.remove(name);
  }
  for (const name of Object.keys(zip.files).filter((n) => /^xl\/worksheets\/(_rels\/)?sheet\d+\.xml(\.rels)?$/.test(n))) {
    const xml = await zip.file(name)!.async('string');
    const cleaned = name.includes('_rels')
      ? xml.replace(/<Relationship [^>]*Type="[^"]*\/(comments|vmlDrawing|threadedComment)"[^>]*\/>/g, '')
      : xml.replace(/<legacyDrawing [^>]*\/>/g, '');
    zip.file(name, cleaned);
  }
  const types = zip.file('[Content_Types].xml');
  if (types) zip.file('[Content_Types].xml', (await types.async('string')).replace(/<Override [^>]*PartName="\/xl\/(comments\d*\.xml|threadedComments\/[^"]*|persons\/[^"]*)"[^>]*\/>/g, ''));
  return zip.generateAsync({ type: 'nodebuffer' });
}

const parseJsonSafe = (v: unknown): unknown => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

@Injectable()
export class BusinessesService implements OnApplicationBootstrap {
  private readonly log = new Logger('BusinessImport');

  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly maps: MapsService, @Optional() private readonly jobs?: JobRunner) {}

  view(b: BusinessRow) {
    return {
      id: String(b.id), name: b.name, contactName: b.contact_name, mobile: b.mobile, address: b.address, city: b.city, pincode: b.pincode, category: b.category,
      source: b.source, isActive: !!b.is_active, createdByEmployeeId: sid(b.created_by_employee_id), createdByName: b.created_by_name ?? null,
      visitCount: Number(b.visit_count ?? 0), lastVisitAt: iso(b.last_visit_at ?? null), createdAt: iso(b.created_at),
    };
  }

  /** The app's view: no internal fields. */
  mobileView(b: BusinessRow) {
    return { id: String(b.id), name: b.name, contactName: b.contact_name, mobile: b.mobile, address: b.address, city: b.city, category: b.category, lastVisitAt: iso(b.last_visit_at ?? null) };
  }

  async get(companyId: number, id: number) {
    const r = await this.db.one<BusinessRow>('SELECT * FROM businesses WHERE id = ? AND company_id = ?', [id, companyId]);
    if (!r) throw notFound('Business');
    return r;
  }

  private async duplicateError(companyId: number, mobile: string) {
    const ex = await this.db.one<BusinessRow>('SELECT id, name, is_active FROM businesses WHERE company_id = ? AND mobile = ?', [companyId, mobile]);
    const what = ex ? `"${ex.name}"${ex.is_active ? '' : ' (deactivated)'}` : 'another business';
    return new AppError('DUPLICATE', `Mobile ${mobile} is already saved for ${what}`, 409, [{ field: 'mobile', code: 'duplicate', message: ex ? String(ex.id) : '' }]);
  }

  /** Admin list with filters. */
  async list(who: AdminPrincipal, q: { search?: string; source?: string; active?: string; city?: string; cursor?: string; limit?: string; page?: string }) {
    const limit = pageLimit(q.limit, 50);
    const where = ['b.company_id = ?'];
    const params: P[] = [who.companyId];
    if (q.search) {
      const like = '%' + q.search.trim().replace(/[%_\\]/g, '\\$&') + '%';
      where.push('(b.name LIKE ? OR b.contact_name LIKE ? OR b.mobile LIKE ? OR b.address LIKE ?)');
      params.push(like, like, like, like);
    }
    if (q.source && (BUSINESS_SOURCES as readonly string[]).includes(q.source)) (where.push('b.source = ?'), params.push(q.source));
    if (q.active === 'true' || q.active === 'false') where.push(q.active === 'true' ? 'b.is_active = 1' : 'b.is_active = 0');
    if (q.city) (where.push('b.city = ?'), params.push(q.city.trim()));
    const page = pageNo(q.page);
    const cur = page ? null : decodeCursor(q.cursor);
    let total: number | undefined;
    if (page) total = Number((await this.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM businesses b WHERE ${where.join(' AND ')}`, params))?.n ?? 0);
    if (cur) (where.push('b.id < ?'), params.push(cur));
    const rows = await this.db.q<BusinessRow>(
      `SELECT b.*, e.name AS created_by_name,
         (SELECT COUNT(*) FROM visits v WHERE v.business_id = b.id) AS visit_count,
         (SELECT MAX(v.check_in_at) FROM visits v WHERE v.business_id = b.id) AS last_visit_at
       FROM businesses b LEFT JOIN employees e ON e.id = b.created_by_employee_id
       WHERE ${where.join(' AND ')} ORDER BY b.id DESC LIMIT ?${page ? ' OFFSET ?' : ''}`,
      page ? [...params, limit, (page - 1) * limit] : [...params, limit + 1],
    );
    if (page) return { items: rows.map((r) => this.view(r)), nextCursor: null, total, page };
    return { items: rows.slice(0, limit).map((r) => this.view(r)), nextCursor: rows.length > limit ? encodeCursor(rows[limit - 1].id) : null };
  }

  async cities(who: AdminPrincipal) {
    const rows = await this.db.q<{ city: string }>("SELECT DISTINCT city FROM businesses WHERE company_id = ? AND city IS NOT NULL AND city <> '' ORDER BY city LIMIT 500", [who.companyId]);
    return rows.map((r) => r.city);
  }

  async counts(who: AdminPrincipal) {
    const r = await this.db.one<{ total: number; active: number; excel: number; app: number }>(
      "SELECT COUNT(*) AS total, SUM(is_active = 1) AS active, SUM(source = 'EXCEL') AS excel, SUM(source = 'APP') AS app FROM businesses WHERE company_id = ?",
      [who.companyId],
    );
    return { total: Number(r?.total ?? 0), active: Number(r?.active ?? 0), excel: Number(r?.excel ?? 0), app: Number(r?.app ?? 0) };
  }

  /**
   * Search for the app. Active businesses only; name matches that start with the text come first.
   * With no text, returns the businesses this employee visited most recently.
   */
  async search(who: EmployeePrincipal, text: string | undefined, limitRaw?: string) {
    const limit = Math.min(pageLimit(limitRaw, 20), 50);
    const t = clean(text ?? '');
    if (t.length < 2) {
      const rows = await this.db.q<BusinessRow>(
        `SELECT b.*, MAX(v.check_in_at) AS last_visit_at FROM visits v JOIN businesses b ON b.id = v.business_id
         WHERE v.company_id = ? AND v.employee_id = ? AND b.is_active = 1 GROUP BY b.id ORDER BY last_visit_at DESC LIMIT ?`,
        [who.companyId, who.id, limit],
      );
      return { recent: true, items: rows.map((r) => this.mobileView(r)) };
    }
    const esc = t.replace(/[%_\\]/g, '\\$&');
    const digits = normalizeMobile(t);
    const isNumber = /^\d{3,10}$/.test(digits);
    const rows = await this.db.q<BusinessRow>(
      `SELECT b.*, (SELECT MAX(v.check_in_at) FROM visits v WHERE v.business_id = b.id AND v.employee_id = ?) AS last_visit_at
       FROM businesses b
       WHERE b.company_id = ? AND b.is_active = 1 AND (b.name LIKE ? OR b.contact_name LIKE ? OR b.address LIKE ? ${isNumber ? 'OR b.mobile LIKE ?' : ''})
       ORDER BY (b.name LIKE ?) DESC, b.name LIMIT ?`,
      [who.id, who.companyId, `%${esc}%`, `%${esc}%`, `%${esc}%`, ...(isNumber ? [`%${digits}%`] : []), `${esc}%`, limit],
    );
    return { recent: false, items: rows.map((r) => this.mobileView(r)) };
  }

  async createFromApp(who: EmployeePrincipal, input: z.infer<typeof mobileBusinessSchema>, meta: ReqMeta) {
    const c = validCoord(input.lat, input.lng);
    if (!c) throw new AppError('INVALID_COORD', 'Turn on location so the shop address can be filled in');
    const address = input.address ?? (await this.maps.reverse(who.companyId, c.lat, c.lng).catch(() => null));
    const contact = input.sameAsName ? input.name : (input.contactName as string);
    try {
      const r = await this.db.exec(
        "INSERT INTO businesses (company_id, name, contact_name, mobile, address, category, lat, lng, source, created_by_employee_id) VALUES (?,?,?,?,?,?,?,?,'APP',?)",
        [who.companyId, input.name, contact, input.mobile, address ? address.slice(0, 255) : null, input.category ?? null, c.lat, c.lng, who.id],
      );
      const b = await this.get(who.companyId, r.insertId);
      await this.audit.record({ companyId: who.companyId, actorType: 'EMPLOYEE', actorId: who.id, action: 'business.create', entity: 'business', entityId: r.insertId, after: this.view(b), ...meta });
      return this.mobileView(b);
    } catch (e) {
      if (isDupError(e)) throw await this.duplicateError(who.companyId, input.mobile);
      throw e;
    }
  }

  async create(who: AdminPrincipal, input: z.infer<typeof adminBusinessSchema>, meta: ReqMeta) {
    const contact = input.sameAsName ? input.name : input.contactName ?? null;
    try {
      const r = await this.db.exec(
        "INSERT INTO businesses (company_id, name, contact_name, mobile, address, city, pincode, category, source, created_by_user_id) VALUES (?,?,?,?,?,?,?,?,'DASHBOARD',?)",
        [who.companyId, input.name, contact, input.mobile ?? null, input.address ?? null, input.city ?? null, input.pincode ?? null, input.category ?? null, who.id],
      );
      const b = this.view(await this.get(who.companyId, r.insertId));
      await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'business.create', entity: 'business', entityId: r.insertId, after: b, ...meta });
      return b;
    } catch (e) {
      if (isDupError(e) && input.mobile) throw await this.duplicateError(who.companyId, input.mobile);
      throw e;
    }
  }

  async update(who: AdminPrincipal, id: number, input: z.infer<typeof adminBusinessUpdateSchema>, meta: ReqMeta) {
    const before = this.view(await this.get(who.companyId, id));
    const map: Record<string, string> = { name: 'name', contactName: 'contact_name', mobile: 'mobile', address: 'address', city: 'city', pincode: 'pincode', category: 'category', isActive: 'is_active' };
    const vals: Record<string, unknown> = { ...input };
    if (input.sameAsName) vals.contactName = input.name ?? before.name;
    const sets: string[] = [];
    const params: P[] = [];
    for (const [k, col] of Object.entries(map)) {
      if (!(k in vals) || vals[k] === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(typeof vals[k] === 'boolean' ? (vals[k] ? 1 : 0) : (vals[k] as P));
    }
    try {
      if (sets.length) await this.db.exec(`UPDATE businesses SET ${sets.join(', ')} WHERE id = ? AND company_id = ?`, [...params, id, who.companyId]);
    } catch (e) {
      if (isDupError(e) && input.mobile) throw await this.duplicateError(who.companyId, input.mobile);
      throw e;
    }
    const after = this.view(await this.get(who.companyId, id));
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'business.update', entity: 'business', entityId: id, before, after, ...meta });
    return after;
  }

  async template(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'PMC SMART TRACK';
    const ws = wb.addWorksheet('Businesses', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = TEMPLATE.map((c) => ({ header: c.header + (c.key === 'name' ? ' *' : ''), key: c.key, width: c.width }));
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF6' } };
    TEMPLATE.forEach((c, i) => (ws.getCell(1, i + 1).note = c.note));
    for (const key of ['mobile', 'pincode']) ws.getColumn(key).numFmt = '@';
    const help = wb.addWorksheet('How to fill');
    help.columns = [{ header: 'Column', key: 'c', width: 18 }, { header: 'What to enter', key: 'w', width: 90 }];
    help.getRow(1).font = { bold: true };
    TEMPLATE.forEach((c) => help.addRow({ c: c.header, w: c.note }));
    help.addRow({});
    help.addRow({ c: 'Rules', w: 'Keep the first row (the headings) as it is. One business per row. Up to ' + LIMITS.maxImportRows + ' rows per file.' });
    help.addRow({ c: '', w: 'Rows with a mistake are skipped and listed after upload with the row number and the reason; the other rows are saved.' });
    help.addRow({ c: '', w: 'Example: Shree Ganesh Traders | Ramesh Gupta | 9876543210 | Shop 12, Laxmi Complex, MG Road | Indore | 452001 | Wholesale' });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /** Reads the sheet and returns the non-empty data rows. Throws INVALID_FILE for a file that is not the template. */
  async parseWorkbook(file: Buffer): Promise<Array<{ row: number; data: Record<string, string> }>> {
    let wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file as unknown as ArrayBuffer);
    } catch {
      // Some tools (LibreOffice, Google Sheets, Python) write cell notes the Excel reader trips over; the notes don't matter here.
      try {
        wb = new ExcelJS.Workbook();
        await wb.xlsx.load((await stripNotes(file)) as unknown as ArrayBuffer);
      } catch {
        throw new AppError('INVALID_FILE', 'This file could not be read. Upload the .xlsx template (Excel 2007 or later).');
      }
    }
    const ws = wb.worksheets.find((w) => w.name.toLowerCase() === 'businesses') ?? wb.worksheets[0];
    if (!ws) throw new AppError('INVALID_FILE', 'The file has no sheets');
    const cols = new Map<string, number>();
    ws.getRow(1).eachCell((cell, col) => {
      const k = HEADER_ALIASES[headerKey(cellText(cell.value))];
      if (k && !cols.has(k)) cols.set(k, col);
    });
    if (!cols.has('name')) throw new AppError('INVALID_FILE', 'The first row must have the column headings from the template. "Business Name" was not found.');
    const rows: Array<{ row: number; data: Record<string, string> }> = [];
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n === 1) return;
      const data: Record<string, string> = {};
      for (const [k, col] of cols) data[k] = clean(cellText(r.getCell(col).value));
      if (Object.values(data).some((v) => v !== '')) rows.push({ row: n, data });
    });
    if (!rows.length) throw new AppError('INVALID_FILE', 'The sheet has no businesses under the headings');
    if (rows.length > LIMITS.maxImportRows) throw new AppError('INVALID_FILE', `The file has ${rows.length} rows. Upload at most ${LIMITS.maxImportRows} rows at a time.`);
    return rows;
  }

  /** Queues an import and returns at once. The file is kept in the job row so the import survives a restart. */
  async queueImport(who: AdminPrincipal, file: Buffer, fileName: string, meta: ReqMeta) {
    const busy = await this.db.one<{ c: number }>("SELECT COUNT(*) AS c FROM business_imports WHERE company_id = ? AND status IN ('QUEUED','RUNNING')", [who.companyId]);
    if (Number(busy?.c ?? 0) >= 3) throw new AppError('RATE_LIMITED', 'Three uploads are already waiting. Let them finish first.');
    const r = await this.db.exec('INSERT INTO business_imports (company_id, user_id, file_name, file) VALUES (?,?,?,?)', [who.companyId, who.id, fileName.slice(0, 255), file]);
    await this.audit.record({ companyId: who.companyId, actorType: 'USER', actorId: who.id, action: 'business.import_queued', entity: 'business_import', entityId: r.insertId, after: { fileName }, ...meta });
    this.enqueue(r.insertId);
    return this.importStatus(who.companyId, r.insertId);
  }

  enqueue(id: number) {
    this.jobs?.enqueue('business-import:' + id, () => this.runImport(id));
  }

  /** Processes one queued import in batches, saving progress after each batch so it can resume where it stopped. */
  async runImport(id: number) {
    const job = await this.db.one<{ id: number; company_id: number; user_id: number; status: string; processed_rows: number; created_count: number; skipped: unknown; file: Buffer | null }>(
      'SELECT id, company_id, user_id, status, processed_rows, created_count, skipped, file FROM business_imports WHERE id = ?',
      [id],
    );
    if (!job || job.status === 'DONE' || job.status === 'FAILED' || !job.file) return;
    const companyId = Number(job.company_id);
    try {
      const rows = await this.parseWorkbook(Buffer.from(job.file));
      await this.db.exec("UPDATE business_imports SET status = 'RUNNING', total_rows = ?, started_at = COALESCE(started_at, NOW(3)) WHERE id = ?", [rows.length, id]);
      const skipped: ImportResult['skipped'] = Array.isArray(parseJsonSafe(job.skipped)) ? (parseJsonSafe(job.skipped) as ImportResult['skipped']) : [];
      let created = Number(job.created_count);
      const seen = new Map<string, number>();
      // Rows already handled before a restart still count for the "repeated in this file" check.
      for (const { row, data } of rows.slice(0, job.processed_rows)) {
        const m = normalizeMobile(data.mobile ?? '');
        if (PATTERNS.phone.test(m) && !seen.has(m)) seen.set(m, row);
      }
      for (let i = job.processed_rows; i < rows.length; i += IMPORT_BATCH) {
        const batch = rows.slice(i, i + IMPORT_BATCH);
        const mobiles = batch.map((b) => normalizeMobile(b.data.mobile ?? '')).filter((m) => PATTERNS.phone.test(m));
        const existing = new Set(
          mobiles.length ? (await this.db.q<{ mobile: string }>('SELECT mobile FROM businesses WHERE company_id = ? AND mobile IN (?)', [companyId, mobiles])).map((r) => r.mobile) : [],
        );
        const good: Array<{ row: number; name: string; values: P[] }> = [];
        for (const { row, data } of batch) {
          const parsed = adminBusinessSchema.safeParse({ ...data, mobile: data.mobile || undefined });
          if (!parsed.success) {
            const first = parsed.error.issues[0];
            skipped.push({ row, name: data.name ?? '', reason: `${TEMPLATE.find((t) => t.key === first.path[0])?.header ?? first.path[0]}: ${first.message}` });
            continue;
          }
          const v = parsed.data;
          if (v.mobile) {
            if (seen.has(v.mobile)) {
              skipped.push({ row, name: v.name, reason: `Mobile ${v.mobile} is repeated (first on row ${seen.get(v.mobile)})` });
              continue;
            }
            seen.set(v.mobile, row);
            if (existing.has(v.mobile)) {
              skipped.push({ row, name: v.name, reason: `Mobile ${v.mobile} is already saved` });
              continue;
            }
          }
          good.push({ row, name: v.name, values: [companyId, v.name, v.contactName ?? v.name, v.mobile ?? null, v.address ?? null, v.city ?? null, v.pincode ?? null, v.category ?? null, 'EXCEL', String(id), job.user_id] });
        }
        if (good.length) {
          const r = await this.db.exec(
            `INSERT IGNORE INTO businesses (company_id, name, contact_name, mobile, address, city, pincode, category, source, import_batch, created_by_user_id) VALUES ${good.map(() => '(?,?,?,?,?,?,?,?,?,?,?)').join(',')}`,
            good.flatMap((g) => g.values),
          );
          created += r.affectedRows;
          if (r.affectedRows < good.length) skipped.push({ row: 0, name: '', reason: `${good.length - r.affectedRows} rows were saved by someone else at the same time and were skipped` });
        }
        await this.db.exec('UPDATE business_imports SET processed_rows = ?, created_count = ?, skipped = ? WHERE id = ?', [Math.min(i + IMPORT_BATCH, rows.length), created, JSON.stringify(skipped), id]);
      }
      skipped.sort((a, b) => a.row - b.row);
      await this.db.exec("UPDATE business_imports SET status = 'DONE', skipped = ?, file = NULL, finished_at = NOW(3) WHERE id = ?", [JSON.stringify(skipped), id]);
      await this.audit.record({ companyId, actorType: 'USER', actorId: Number(job.user_id), action: 'business.import', entity: 'business_import', entityId: id, after: { totalRows: rows.length, created, skipped: skipped.length } });
    } catch (e) {
      const message = e instanceof AppError ? e.message : 'The import stopped because of a server error. Upload the file again.';
      if (!(e instanceof AppError)) this.log.error(`Business import ${id} failed: ${(e as Error).message}`);
      await this.db.exec("UPDATE business_imports SET status = 'FAILED', error = ?, file = NULL, finished_at = NOW(3) WHERE id = ?", [message.slice(0, 500), id]);
    }
  }

  async importStatus(companyId: number, id: number) {
    const r = await this.db.one<ImportRow>('SELECT id, file_name, status, total_rows, processed_rows, created_count, skipped, error, created_at, finished_at FROM business_imports WHERE id = ? AND company_id = ?', [id, companyId]);
    if (!r) throw notFound('Import');
    return this.importView(r);
  }

  async recentImports(companyId: number) {
    const rows = await this.db.q<ImportRow>('SELECT id, file_name, status, total_rows, processed_rows, created_count, NULL AS skipped, error, created_at, finished_at FROM business_imports WHERE company_id = ? ORDER BY id DESC LIMIT 10', [companyId]);
    return rows.map((r) => this.importView(r));
  }

  private importView(r: ImportRow) {
    const skipped = (parseJsonSafe(r.skipped) as ImportResult['skipped'] | null) ?? [];
    return {
      id: String(r.id), fileName: r.file_name, status: r.status as 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED',
      totalRows: Number(r.total_rows), processedRows: Number(r.processed_rows), created: Number(r.created_count), skippedCount: skipped.length, skipped,
      error: r.error, createdAt: iso(r.created_at), finishedAt: iso(r.finished_at),
    };
  }

  /** On start-up, put back imports that were waiting or half done when the server stopped. */
  async onApplicationBootstrap() {
    const rows = await this.db.q<{ id: number }>("SELECT id FROM business_imports WHERE status IN ('QUEUED','RUNNING') AND file IS NOT NULL ORDER BY id").catch(() => []);
    for (const r of rows) this.enqueue(Number(r.id));
  }

  async export(who: AdminPrincipal): Promise<Buffer> {
    const rows = await this.db.q<BusinessRow>('SELECT * FROM businesses WHERE company_id = ? ORDER BY name LIMIT 50000', [who.companyId]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Businesses', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [...TEMPLATE.map((c) => ({ header: c.header, key: c.key, width: c.width })), { header: 'Added by', key: 'source', width: 12 }, { header: 'Active', key: 'active', width: 8 }];
    ws.getRow(1).font = { bold: true };
    for (const b of rows) ws.addRow({ name: b.name, contactName: b.contact_name, mobile: b.mobile, address: b.address, city: b.city, pincode: b.pincode, category: b.category, source: b.source, active: b.is_active ? 'Yes' : 'No' });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const excelUpload = FileInterceptor('file', { limits: { fileSize: LIMITS.maxImportBytes, files: 1 } });

class ListQuery {
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @IsOptional() @IsIn(BUSINESS_SOURCES) source?: string;
  @IsOptional() @IsIn(['true', 'false']) active?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @IsOptional() @IsString() limit?: string;
}

class SearchQuery {
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @IsOptional() @IsString() limit?: string;
}

@Controller('admin/businesses')
export class BusinessesAdminController {
  constructor(private readonly svc: BusinessesService) {}

  @Dashboard() @Get()
  async list(@Auth() who: AdminPrincipal, @Query() q: ListQuery) {
    return paged(await this.svc.list(who, q));
  }

  @Dashboard() @Get('summary')
  async summary(@Auth() who: AdminPrincipal) {
    return { ...(await this.svc.counts(who)), cities: await this.svc.cities(who) };
  }

  @Dashboard() @Get('template.xlsx')
  async template(@Res() res: Response) {
    res.setHeader('Content-Type', XLSX);
    res.setHeader('Content-Disposition', 'attachment; filename="businesses-template.xlsx"');
    res.send(await this.svc.template());
  }

  @Dashboard() @Get('export.xlsx')
  async export(@Auth() who: AdminPrincipal, @Res() res: Response) {
    res.setHeader('Content-Type', XLSX);
    res.setHeader('Content-Disposition', `attachment; filename="businesses-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(await this.svc.export(who));
  }

  /** Queues the import and answers at once (202); poll GET imports/:id for progress. */
  @AdminOnly() @Post('import') @HttpCode(202) @UseInterceptors(excelUpload)
  import(@Auth() who: AdminPrincipal, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: ReqMeta) {
    if (!file?.buffer?.length) throw new AppError('VALIDATION_FAILED', 'Choose the filled-in Excel file to upload', 400, [{ field: 'file', code: 'required', message: 'Attach the .xlsx file' }]);
    if (file.buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new AppError('INVALID_FILE', 'This file could not be read. Upload the .xlsx template (Excel 2007 or later).');
    return this.svc.queueImport(who, file.buffer, file.originalname || 'businesses.xlsx', meta);
  }

  @Dashboard() @Get('imports')
  imports(@Auth() who: AdminPrincipal) {
    return this.svc.recentImports(who.companyId);
  }

  @Dashboard() @Get('imports/:id')
  importStatus(@Auth() who: AdminPrincipal, @Param('id') id: string) {
    return this.svc.importStatus(who.companyId, parseId(id));
  }

  @Dashboard() @Post()
  create(@Auth() who: AdminPrincipal, @Body() body: unknown, @Meta() meta: ReqMeta) {
    return this.svc.create(who, parseForm(adminBusinessSchema, body), meta);
  }

  @Dashboard() @Patch(':id')
  update(@Auth() who: AdminPrincipal, @Param('id') id: string, @Body() body: unknown, @Meta() meta: ReqMeta) {
    return this.svc.update(who, parseId(id), parseForm(adminBusinessUpdateSchema, body), meta);
  }
}

@Controller('mobile/businesses')
export class BusinessesMobileController {
  constructor(private readonly svc: BusinessesService) {}

  @Mobile() @Get()
  search(@Auth() who: EmployeePrincipal, @Query() q: SearchQuery) {
    return this.svc.search(who, q.search, q.limit);
  }

  @Mobile() @Post()
  create(@Auth() who: EmployeePrincipal, @Body() body: unknown, @Meta() meta: ReqMeta) {
    return this.svc.createFromApp(who, parseForm(mobileBusinessSchema, body), meta);
  }
}

@Module({ imports: [MapsModule], controllers: [BusinessesAdminController, BusinessesMobileController], providers: [BusinessesService], exports: [BusinessesService] })
export class BusinessesModule {}

export type { BusinessSource };
