import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { config } from '../config.js';

export interface MediaStorage {
  saveBuffer(subdir: string, ext: string, data: Buffer): Promise<string>;
  saveUpload(ext: string, data: Buffer): Promise<string>;
  saveLogo(ext: string, data: Buffer): Promise<string>;
  readMedia(ref: string): Promise<Buffer>;
  readLogo(logoRef: string): Promise<Buffer>;
  getOutputPath(subdir: string, filename: string): Promise<string>;
  cleanupTempMedia(ttlHours?: number): Promise<number>;
}

export class HybridMediaStorage implements MediaStorage {
  private readonly s3: S3Client | null;

  constructor(private readonly baseDir = config.STORAGE_DIR) {
    if (
      config.R2_ENABLED &&
      config.R2_ACCOUNT_ID &&
      config.R2_ACCESS_KEY_ID &&
      config.R2_SECRET_ACCESS_KEY
    ) {
      this.s3 = new S3Client({
        region: 'auto',
        endpoint: `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: config.R2_ACCESS_KEY_ID,
          secretAccessKey: config.R2_SECRET_ACCESS_KEY,
        },
      });
    } else {
      this.s3 = null;
    }
  }

  /**
   * Saves a buffer to local disk.
   */
  async saveBuffer(subdir: string, ext: string, data: Buffer): Promise<string> {
    const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
    const dir = path.join(this.baseDir, subdir);
    await fs.mkdir(dir, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${cleanExt}`;
    const fullPath = path.join(dir, filename);
    await fs.writeFile(fullPath, data);
    return fullPath;
  }

  private async putR2(prefix: string, ext: string, data: Buffer): Promise<string> {
    if (!this.s3 || !config.R2_BUCKET_NAME) {
      throw new Error('R2 is not configured');
    }
    const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
    const key = `${prefix}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${cleanExt}`;
    const contentType =
      cleanExt === '.png' ? 'image/png' : cleanExt === '.mp4' ? 'video/mp4' : 'image/jpeg';
    await this.s3.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: key,
        Body: data,
        ContentType: contentType,
      })
    );
    return `r2://${key}`;
  }

  /**
   * Saves user-uploaded photos to Cloudflare R2 when configured (survives Render hibernation/restarts),
   * or local storage/uploads/ otherwise.
   */
  async saveUpload(ext: string, data: Buffer): Promise<string> {
    if (this.s3 && config.R2_BUCKET_NAME) {
      return this.putR2('uploads', ext, data);
    }
    return this.saveBuffer('uploads', ext, data);
  }

  /**
   * Saves permanent brand logos to Cloudflare R2 when configured, or local storage/logos/ otherwise.
   */
  async saveLogo(ext: string, data: Buffer): Promise<string> {
    if (this.s3 && config.R2_BUCKET_NAME) {
      return this.putR2('logos', ext, data);
    }
    return this.saveBuffer('logos', ext, data);
  }

  async readMedia(ref: string): Promise<Buffer> {
    if (ref.startsWith('r2://')) {
      if (!this.s3 || !config.R2_BUCKET_NAME) {
        throw new Error('R2 media referenced but R2 is not configured');
      }
      const key = ref.slice('r2://'.length);
      const res = await this.s3.send(
        new GetObjectCommand({ Bucket: config.R2_BUCKET_NAME, Key: key })
      );
      if (!res.Body) throw new Error(`Empty R2 body for ${key}`);
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    }
    return fs.readFile(ref);
  }

  async readLogo(logoRef: string): Promise<Buffer> {
    return this.readMedia(logoRef);
  }

  async getOutputPath(subdir: string, filename: string): Promise<string> {
    const dir = path.join(this.baseDir, subdir);
    await fs.mkdir(dir, { recursive: true });
    return path.join(dir, filename);
  }

  /**
   * Removes expired temporary files from uploads/, outputs/, and tmp/ while preserving logos/.
   */
  async cleanupTempMedia(ttlHours = config.TEMP_MEDIA_TTL_HOURS): Promise<number> {
    const cutoff = Date.now() - ttlHours * 3600 * 1000;
    const tempDirs = ['uploads', 'outputs', 'tmp'];
    let deleted = 0;

    for (const sub of tempDirs) {
      const dir = path.join(this.baseDir, sub);
      let entries: string[];
      try {
        entries = await fs.readdir(dir);
      } catch {
        continue;
      }

      for (const name of entries) {
        const full = path.join(dir, name);
        try {
          const stat = await fs.stat(full);
          if (stat.mtimeMs < cutoff) {
            await fs.rm(full, { recursive: true, force: true });
            deleted++;
          }
        } catch {
          // Ignore race conditions
        }
      }
    }

    return deleted;
  }
}

export const mediaStorage = new HybridMediaStorage();
