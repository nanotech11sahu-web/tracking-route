import { AppError } from '../common/errors';

export type ImageKind = 'jpeg' | 'png';

export function sniffImage(buf: Buffer): ImageKind | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

function stripJpeg(buf: Buffer): Buffer {
  const out: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) throw new AppError('INVALID_FILE', 'The image is damaged');
    const marker = buf[i + 1];
    if (marker === 0xda) {
      out.push(buf.subarray(i));
      return Buffer.concat(out);
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) throw new AppError('INVALID_FILE', 'The image is damaged');
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  throw new AppError('INVALID_FILE', 'The image is damaged');
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

function stripPng(buf: Buffer): Buffer {
  const out: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    const end = i + 12 + len;
    if (end > buf.length) throw new AppError('INVALID_FILE', 'The image is damaged');
    if (!PNG_DROP.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') return Buffer.concat(out);
  }
  throw new AppError('INVALID_FILE', 'The image is damaged');
}

export function sanitizeImage(buf: Buffer, maxBytes: number): { data: Buffer; kind: ImageKind } {
  if (buf.length > maxBytes) throw new AppError('FILE_TOO_LARGE', `The image must be at most ${Math.round(maxBytes / 1024)} KB`);
  const kind = sniffImage(buf);
  if (!kind) throw new AppError('INVALID_FILE', 'Only JPEG or PNG images are accepted');
  return { data: kind === 'jpeg' ? stripJpeg(buf) : stripPng(buf), kind };
}
