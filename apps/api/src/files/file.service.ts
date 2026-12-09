import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';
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

export class CloudinaryStore implements FileStore {
  readonly configured: boolean;

  constructor(url: string) {
    this.configured = !!url;
    if (url) {
      process.env.CLOUDINARY_URL = url;
      cloudinary.config({ secure: true });
    }
  }

  upload(data: Buffer, folder: string): Promise<StoredFile> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, public_id: randomBytes(16).toString('hex'), type: 'authenticated', resource_type: 'image', overwrite: false },
        (err, res?: UploadApiResponse) => (err || !res ? reject(err ?? new Error('Upload failed')) : resolve({ publicId: res.public_id, bytes: res.bytes })),
      );
      stream.end(data);
    });
  }

  signedUrl(publicId: string, ttlSec: number): string {
    return cloudinary.utils.private_download_url(publicId, 'jpg', { type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + ttlSec, resource_type: 'image' });
  }

  async delete(publicId: string) {
    await cloudinary.uploader.destroy(publicId, { type: 'authenticated', resource_type: 'image' });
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
