import { Redis } from 'ioredis';
import type { DatabaseSync } from 'node:sqlite';
import type { BrandProfile } from '../types/session.js';
import { openPromoBotDb } from './sqlite.js';

export interface ProfileStore {
  get(phone: string): Promise<BrandProfile | null>;
  set(profile: BrandProfile): Promise<void>;
}

export const DEFAULT_BRAND_PROFILE: Omit<BrandProfile, 'phone' | 'updatedAt'> = {
  businessName: 'PromoBot AI',
  businessCategory: 'Local Business',
  displayPhone: '',
};

export class SqliteProfileStore implements ProfileStore {
  private readonly db: DatabaseSync;

  constructor(db?: DatabaseSync) {
    this.db = db ?? openPromoBotDb();
  }

  async get(phone: string): Promise<BrandProfile | null> {
    const row = this.db
      .prepare(
        `SELECT phone, business_name, business_category, display_phone, accent_color, logo_path, updated_at
         FROM brand_profiles WHERE phone = ?`
      )
      .get(phone) as
      | {
          phone: string;
          business_name: string;
          business_category: string;
          display_phone: string;
          accent_color: string | null;
          logo_path: string | null;
          updated_at: number;
        }
      | undefined;

    if (!row) return null;

    return {
      phone: row.phone,
      businessName: row.business_name,
      businessCategory: row.business_category,
      displayPhone: row.display_phone,
      accentColor: row.accent_color ?? undefined,
      logoPath: row.logo_path ?? undefined,
      updatedAt: row.updated_at,
    };
  }

  async set(profile: BrandProfile): Promise<void> {
    const updatedAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO brand_profiles (phone, business_name, business_category, display_phone, accent_color, logo_path, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(phone) DO UPDATE SET
           business_name = excluded.business_name,
           business_category = excluded.business_category,
           display_phone = excluded.display_phone,
           accent_color = excluded.accent_color,
           logo_path = excluded.logo_path,
           updated_at = excluded.updated_at`
      )
      .run(
        profile.phone,
        profile.businessName,
        profile.businessCategory,
        profile.displayPhone,
        profile.accentColor ?? null,
        profile.logoPath ?? null,
        updatedAt
      );
  }
}

export class RedisProfileStore implements ProfileStore {
  private readonly prefix = 'promobot:brand:';

  constructor(private readonly redis: Redis) {}

  async get(phone: string): Promise<BrandProfile | null> {
    const raw = await this.redis.get(`${this.prefix}${phone}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as BrandProfile;
    } catch {
      return null;
    }
  }

  async set(profile: BrandProfile): Promise<void> {
    const updated: BrandProfile = { ...profile, updatedAt: Date.now() };
    await this.redis.set(`${this.prefix}${profile.phone}`, JSON.stringify(updated));
  }
}

export function createProfileStore(redis?: Redis, db?: DatabaseSync): ProfileStore {
  return redis ? new RedisProfileStore(redis) : new SqliteProfileStore(db);
}
