import { Redis } from 'ioredis';
import type { DatabaseSync } from 'node:sqlite';
import { openPromoBotDb } from './sqlite.js';

export interface GuardStore {
  /** Returns true if messageId has NOT been seen yet (and marks it seen). Returns false on duplicate. */
  claimMessage(messageId: string, ttlSeconds?: number): Promise<boolean>;
  /** Returns remaining daily credits without consuming any. */
  getRemainingQuota(
    phone: string,
    limit: number
  ): Promise<{ used: number; remaining: number; limit: number }>;
  /** Increments daily credit usage by `cost` if within limit. Returns { allowed, remaining, cost }. */
  consumeDailyQuota(
    phone: string,
    limit: number,
    cost?: number
  ): Promise<{ allowed: boolean; remaining: number; cost: number }>;
}

function getDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export class SqliteGuardStore implements GuardStore {
  private readonly db: DatabaseSync;

  constructor(db?: DatabaseSync) {
    this.db = db ?? openPromoBotDb();
  }

  async claimMessage(messageId: string, ttlSeconds = 24 * 3600): Promise<boolean> {
    const now = Date.now();
    // Opportunistic cleanup of expired dedup records
    this.db.prepare('DELETE FROM processed_messages WHERE expires_at < ?').run(now);

    const result = this.db
      .prepare('INSERT OR IGNORE INTO processed_messages (message_id, expires_at) VALUES (?, ?)')
      .run(messageId, now + ttlSeconds * 1000);

    return Number(result.changes) > 0;
  }

  async getRemainingQuota(
    phone: string,
    limit: number
  ): Promise<{ used: number; remaining: number; limit: number }> {
    const dayKey = getDayKey();
    const row = this.db
      .prepare('SELECT count FROM daily_usage WHERE phone = ? AND day_key = ?')
      .get(phone, dayKey) as { count: number } | undefined;

    const used = row?.count ?? 0;
    return { used, remaining: Math.max(0, limit - used), limit };
  }

  async consumeDailyQuota(
    phone: string,
    limit: number,
    cost = 1
  ): Promise<{ allowed: boolean; remaining: number; cost: number }> {
    const dayKey = getDayKey();
    const row = this.db
      .prepare('SELECT count FROM daily_usage WHERE phone = ? AND day_key = ?')
      .get(phone, dayKey) as { count: number } | undefined;

    const current = row?.count ?? 0;
    if (current + cost > limit) {
      return { allowed: false, remaining: Math.max(0, limit - current), cost };
    }

    this.db
      .prepare(
        `INSERT INTO daily_usage (phone, day_key, count) VALUES (?, ?, ?)
         ON CONFLICT(phone, day_key) DO UPDATE SET count = count + ?`
      )
      .run(phone, dayKey, cost, cost);

    return { allowed: true, remaining: Math.max(0, limit - (current + cost)), cost };
  }
}

export class RedisGuardStore implements GuardStore {
  constructor(private readonly redis: Redis) {}

  async claimMessage(messageId: string, ttlSeconds = 24 * 3600): Promise<boolean> {
    const res = await this.redis.set(
      `promobot:dedup:${messageId}`,
      '1',
      'EX',
      ttlSeconds,
      'NX'
    );
    return res === 'OK';
  }

  async getRemainingQuota(
    phone: string,
    limit: number
  ): Promise<{ used: number; remaining: number; limit: number }> {
    const key = `promobot:quota:${phone}:${getDayKey()}`;
    const currentRaw = await this.redis.get(key);
    const used = currentRaw ? parseInt(currentRaw, 10) : 0;
    return { used, remaining: Math.max(0, limit - used), limit };
  }

  async consumeDailyQuota(
    phone: string,
    limit: number,
    cost = 1
  ): Promise<{ allowed: boolean; remaining: number; cost: number }> {
    const key = `promobot:quota:${phone}:${getDayKey()}`;
    const currentRaw = await this.redis.get(key);
    const current = currentRaw ? parseInt(currentRaw, 10) : 0;
    if (current + cost > limit) {
      return { allowed: false, remaining: Math.max(0, limit - current), cost };
    }
    const next = await this.redis.incrby(key, cost);
    if (next === cost) {
      await this.redis.expire(key, 48 * 3600);
    }
    return { allowed: next <= limit, remaining: Math.max(0, limit - next), cost };
  }
}

export function createGuardStore(redis?: Redis, db?: DatabaseSync): GuardStore {
  return redis ? new RedisGuardStore(redis) : new SqliteGuardStore(db);
}
