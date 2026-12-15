import crypto from 'node:crypto';
import type { Redis } from 'ioredis';
import type { DatabaseSync } from 'node:sqlite';
import { openPromoBotDb } from './sqlite.js';

export interface MetaAdConnection {
  phone: string;
  metaUserId?: string;
  accessToken: string;
  adAccountId: string;
  adAccountName: string;
  adAccountCurrency: string;
  pageId: string;
  pageName: string;
  pageAccessToken?: string;
  instagramActorId?: string;
  connectedAt: number;
}

export interface MetaAdsStore {
  createOAuthState(phone: string, ttlSeconds?: number): Promise<string>;
  consumeOAuthState(state: string): Promise<string | null>;
  createBillingToken(phone: string, ttlSeconds?: number): Promise<string>;
  getBillingTokenPhone(token: string): Promise<string | null>;
  deleteBillingToken(token: string): Promise<void>;
  getConnection(phone: string): Promise<MetaAdConnection | null>;
  setConnection(conn: MetaAdConnection): Promise<void>;
  deleteConnection(phone: string): Promise<void>;
  deleteByMetaUserId(metaUserId: string): Promise<void>;
}

export class SqliteMetaAdsStore implements MetaAdsStore {
  private readonly db: DatabaseSync;

  constructor(db?: DatabaseSync) {
    this.db = db ?? openPromoBotDb();
  }

  async createOAuthState(phone: string, ttlSeconds = 15 * 60): Promise<string> {
    const state = crypto.randomBytes(18).toString('hex');
    const now = Date.now();
    this.db.prepare('DELETE FROM meta_oauth_states WHERE expires_at < ?').run(now);
    this.db
      .prepare('INSERT INTO meta_oauth_states (state, phone, expires_at) VALUES (?, ?, ?)')
      .run(state, phone, now + ttlSeconds * 1000);
    return state;
  }

  async consumeOAuthState(state: string): Promise<string | null> {
    const now = Date.now();
    const row = this.db
      .prepare('SELECT phone, expires_at FROM meta_oauth_states WHERE state = ?')
      .get(state) as { phone: string; expires_at: number } | undefined;
    this.db.prepare('DELETE FROM meta_oauth_states WHERE state = ?').run(state);
    if (!row || row.expires_at < now) return null;
    return row.phone;
  }

  async createBillingToken(phone: string, ttlSeconds = 15 * 60): Promise<string> {
    const token = crypto.randomBytes(18).toString('hex');
    const now = Date.now();
    this.db.prepare('DELETE FROM meta_billing_tokens WHERE expires_at < ?').run(now);
    this.db
      .prepare('INSERT INTO meta_billing_tokens (token, phone, expires_at) VALUES (?, ?, ?)')
      .run(token, phone, now + ttlSeconds * 1000);
    return token;
  }

  async getBillingTokenPhone(token: string): Promise<string | null> {
    const now = Date.now();
    const row = this.db
      .prepare('SELECT phone, expires_at FROM meta_billing_tokens WHERE token = ?')
      .get(token) as { phone: string; expires_at: number } | undefined;
    if (!row || row.expires_at < now) {
      this.db.prepare('DELETE FROM meta_billing_tokens WHERE token = ?').run(token);
      return null;
    }
    return row.phone;
  }

  async deleteBillingToken(token: string): Promise<void> {
    this.db.prepare('DELETE FROM meta_billing_tokens WHERE token = ?').run(token);
  }

  async getConnection(phone: string): Promise<MetaAdConnection | null> {
    const row = this.db
      .prepare(
        `SELECT phone, meta_user_id, access_token, ad_account_id, ad_account_name,
                ad_account_currency, page_id, page_name, page_access_token,
                instagram_actor_id, connected_at
         FROM meta_ad_connections WHERE phone = ?`
      )
      .get(phone) as
      | {
          phone: string;
          meta_user_id: string | null;
          access_token: string;
          ad_account_id: string;
          ad_account_name: string;
          ad_account_currency: string;
          page_id: string;
          page_name: string;
          page_access_token: string | null;
          instagram_actor_id: string | null;
          connected_at: number;
        }
      | undefined;

    if (!row) return null;
    return {
      phone: row.phone,
      metaUserId: row.meta_user_id ?? undefined,
      accessToken: row.access_token,
      adAccountId: row.ad_account_id,
      adAccountName: row.ad_account_name,
      adAccountCurrency: row.ad_account_currency,
      pageId: row.page_id,
      pageName: row.page_name,
      pageAccessToken: row.page_access_token ?? undefined,
      instagramActorId: row.instagram_actor_id ?? undefined,
      connectedAt: row.connected_at,
    };
  }

  async setConnection(conn: MetaAdConnection): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO meta_ad_connections
          (phone, meta_user_id, access_token, ad_account_id, ad_account_name,
           ad_account_currency, page_id, page_name, page_access_token,
           instagram_actor_id, connected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(phone) DO UPDATE SET
           meta_user_id = excluded.meta_user_id,
           access_token = excluded.access_token,
           ad_account_id = excluded.ad_account_id,
           ad_account_name = excluded.ad_account_name,
           ad_account_currency = excluded.ad_account_currency,
           page_id = excluded.page_id,
           page_name = excluded.page_name,
           page_access_token = excluded.page_access_token,
           instagram_actor_id = excluded.instagram_actor_id,
           connected_at = excluded.connected_at`
      )
      .run(
        conn.phone,
        conn.metaUserId ?? null,
        conn.accessToken,
        conn.adAccountId,
        conn.adAccountName,
        conn.adAccountCurrency,
        conn.pageId,
        conn.pageName,
        conn.pageAccessToken ?? null,
        conn.instagramActorId ?? null,
        conn.connectedAt
      );
  }

  async deleteConnection(phone: string): Promise<void> {
    this.db.prepare('DELETE FROM meta_ad_connections WHERE phone = ?').run(phone);
  }

  async deleteByMetaUserId(metaUserId: string): Promise<void> {
    this.db.prepare('DELETE FROM meta_ad_connections WHERE meta_user_id = ?').run(metaUserId);
  }
}

export class RedisMetaAdsStore implements MetaAdsStore {
  constructor(private readonly redis: Redis) {}

  private connKey(phone: string): string {
    return `promobot:meta_ads:${phone}`;
  }

  private userMapKey(metaUserId: string): string {
    return `promobot:meta_uid:${metaUserId}`;
  }

  async createOAuthState(phone: string, ttlSeconds = 15 * 60): Promise<string> {
    const state = crypto.randomBytes(18).toString('hex');
    await this.redis.set(`promobot:meta_oauth:${state}`, phone, 'EX', ttlSeconds);
    return state;
  }

  async consumeOAuthState(state: string): Promise<string | null> {
    const key = `promobot:meta_oauth:${state}`;
    const phone = await this.redis.get(key);
    if (phone) await this.redis.del(key);
    return phone;
  }

  async createBillingToken(phone: string, ttlSeconds = 15 * 60): Promise<string> {
    const token = crypto.randomBytes(18).toString('hex');
    await this.redis.set(`promobot:meta_billing:${token}`, phone, 'EX', ttlSeconds);
    return token;
  }

  async getBillingTokenPhone(token: string): Promise<string | null> {
    return this.redis.get(`promobot:meta_billing:${token}`);
  }

  async deleteBillingToken(token: string): Promise<void> {
    await this.redis.del(`promobot:meta_billing:${token}`);
  }

  async getConnection(phone: string): Promise<MetaAdConnection | null> {
    const raw = await this.redis.get(this.connKey(phone));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MetaAdConnection;
    } catch {
      return null;
    }
  }

  async setConnection(conn: MetaAdConnection): Promise<void> {
    await this.redis.set(this.connKey(conn.phone), JSON.stringify(conn));
    if (conn.metaUserId) {
      await this.redis.set(this.userMapKey(conn.metaUserId), conn.phone);
    }
  }

  async deleteConnection(phone: string): Promise<void> {
    const existing = await this.getConnection(phone);
    await this.redis.del(this.connKey(phone));
    if (existing?.metaUserId) {
      await this.redis.del(this.userMapKey(existing.metaUserId));
    }
  }

  async deleteByMetaUserId(metaUserId: string): Promise<void> {
    const phone = await this.redis.get(this.userMapKey(metaUserId));
    if (phone) {
      await this.redis.del(this.connKey(phone));
    }
    await this.redis.del(this.userMapKey(metaUserId));
  }
}

export function createMetaAdsStore(redis?: Redis, db?: DatabaseSync): MetaAdsStore {
  return redis ? new RedisMetaAdsStore(redis) : new SqliteMetaAdsStore(db);
}
