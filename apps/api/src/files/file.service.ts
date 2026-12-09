import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { UploadApiResponse, v2 as CloudinaryV2 } from 'cloudinary';
import { ENV, Env } from '../config/env';
import { AppError } from '../common/errors';
import { sanitizeImage } from './image';

export interface StoredFile {
  publicId: string;
  bytes: number;
}

export interface FileStore {
  readonly configured: boolean;
  upload(data: Buffer, folder: string): Promise<StoredFile>;
  signedUrl(publicId: string, ttlSec: number): string;
  delete(publicId: string): Promise<void>;
}

/** Accepts the value as people paste it: with a `CLOUDINARY_URL=` prefix, quotes or spaces. */
export function cleanCloudinaryUrl(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^CLOUDINARY_URL\s*=\s*/i, '').replace(/^['"]|['"]$/g, '').trim();
}

export class CloudinaryStore implements FileStore {
  readonly configured: boolean;
  private sdk!: typeof CloudinaryV2;

  constructor(raw: string) {
    // The SDK reads CLOUDINARY_URL when it loads and throws on a bad value, so clean it first and load it lazily.
    const url = cleanCloudinaryUrl(raw);
    const valid = /^cloudinary:\/\/[^:@\s]+:[^@\s]+@[^\s]+$/.test(url);
    if (url && !valid) new Logger('Files').error('CLOUDINARY_URL is not valid; it must look like cloudinary://API_KEY:API_SECRET@CLOUD_NAME. Photo uploads are off.');
    if (valid) process.env.CLOUDINARY_URL = url;
    else delete process.env.CLOUDINARY_URL;
    this.configured = valid;
    if (valid) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.sdk = (require('cloudinary') as { v2: typeof CloudinaryV2 }).v2;
      this.sdk.config({ secure: true });
    }
  }

  upload(data: Buffer, folder: string): Promise<StoredFile> {
    return new Promise((resolve, reject) => {
      const stream = this.sdk.uploader.upload_stream(
        { folder, public_id: randomBytes(16).toString('hex'), type: 'authenticated', resource_type: 'image', overwrite: false },
        (err, res?: UploadApiResponse) => (err || !res ? reject(err ?? new Error('Upload failed')) : resolve({ publicId: res.public_id, bytes: res.bytes })),
      );
      stream.end(data);
    });
  }

  signedUrl(publicId: string, ttlSec: number): string {
    return this.sdk.utils.private_download_url(publicId, 'jpg', { type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + ttlSec, resource_type: 'image' });
  }

  async delete(publicId: string) {
    await this.sdk.uploader.destroy(publicId, { type: 'authenticated', resource_type: 'image' });
  }
}

export const FILE_STORE = Symbol('FILE_STORE');

@Injectable()
export class FileService {
  private readonly log = new Logger('Files');
  private store: FileStore;

  constructor(@Inject(ENV) env: Env) {
    this.store = new CloudinaryStore(env.CLOUDINARY_URL);
  }

  useStore(store: FileStore) {
    this.store = store;
  }

  get configured() {
    return this.store.configured;
  }

  async uploadImage(companyId: number, kind: 'selfies' | 'visits', raw: Buffer, maxBytes: number): Promise<string> {
    const { data } = sanitizeImage(raw, maxBytes);
    if (!this.store.configured) throw new AppError('STORAGE_UNAVAILABLE', 'Photo storage is not configured on the server. Try again later.');
    try {
      return (await this.store.upload(data, `fieldtrack/${companyId}/${kind}`)).publicId;
    } catch (e) {
      this.log.error('Upload failed: ' + (e as Error).message);
      throw new AppError('STORAGE_UNAVAILABLE', 'Could not store the photo. Try again later.');
    }
  }

  signedUrl(publicId: string, ttlSec = 300) {
    if (!this.store.configured) throw new AppError('STORAGE_UNAVAILABLE', 'Photo storage is not configured');
    return this.store.signedUrl(publicId, ttlSec);
  }

  async delete(publicId: string) {
    if (!this.store.configured) return;
    await this.store.delete(publicId).catch((e: Error) => this.log.warn('Delete failed: ' + e.message));
  }
}
