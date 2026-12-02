import { Redis } from 'ioredis';
import type { DatabaseSync } from 'node:sqlite';
import { openPromoBotDb } from './sqlite.js';

export interface GuardStore {
  /** Returns true if messageId has NOT been seen yet (and marks it seen). Returns false on duplicate. */
  claimMessage(messageId: string, ttlSeconds?: number): Promise<boolean>;
  /** Increments daily generation count if under limit. Returns { allowed, remaining }. */
  consumeDailyQuota(phone: string, limit: number): Promise<{ allowed: boolean; remaining: number }>;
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

  async consumeDailyQuota(
    phone: string,
    limit: number
  ): Promise<{ allowed: boolean; remaining: number }> {
    const dayKey = getDayKey();
    const row = this.db
      .prepare('SELECT count FROM daily_usage WHERE phone = ? AND day_key = ?')
      .get(phone, dayKey) as { count: number } | undefined;

    const current = row?.count ?? 0;
    if (current >= limit) {
      return { allowed: false, remaining: 0 };
    }

    this.db
      .prepare(
        `INSERT INTO daily_usage (phone, day_key, count) VALUES (?, ?, 1)
         ON CONFLICT(phone, day_key) DO UPDATE SET count = count + 1`
      )
      .run(phone, dayKey);

    return { allowed: true, remaining: Math.max(0, limit - (current + 1)) };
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

  async consumeDailyQuota(
    phone: string,
    limit: number
  ): Promise<{ allowed: boolean; remaining: number }> {
    const key = `promobot:quota:${phone}:${getDayKey()}`;
    const currentRaw = await this.redis.get(key);
    const current = currentRaw ? parseInt(currentRaw, 10) : 0;
    if (current >= limit) {
      return { allowed: false, remaining: 0 };
    }
    const next = await this.redis.incr(key);
    if (next === 1) {
      await this.redis.expire(key, 48 * 3600);
    }
    return { allowed: next <= limit, remaining: Math.max(0, limit - next) };
  }
}

export function createGuardStore(redis?: Redis, db?: DatabaseSync): GuardStore {
  return redis ? new RedisGuardStore(redis) : new SqliteGuardStore(db);
}
