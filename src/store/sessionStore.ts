import { Redis } from 'ioredis';
import type { UserSession } from '../types/session.js';

const SESSION_TTL_SECONDS = 30 * 60; // 30 minutes

export interface SessionStore {
  get(phone: string): Promise<UserSession | null>;
  set(session: UserSession): Promise<void>;
  delete(phone: string): Promise<void>;
}

export class MemorySessionStore implements SessionStore {
  private readonly store = new Map<string, { data: UserSession; expiresAt: number }>();

  async get(phone: string): Promise<UserSession | null> {
    const entry = this.store.get(phone);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(phone);
      return null;
    }
    return entry.data;
  }

  async set(session: UserSession): Promise<void> {
    const updated: UserSession = { ...session, updatedAt: Date.now() };
    this.store.set(session.phone, {
      data: updated,
      expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
    });
  }

  async delete(phone: string): Promise<void> {
    this.store.delete(phone);
  }
}

export class RedisSessionStore implements SessionStore {
  private readonly prefix = 'snap2post:session:';

  constructor(private readonly redis: Redis) {}

  async get(phone: string): Promise<UserSession | null> {
    const raw = await this.redis.get(`${this.prefix}${phone}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as UserSession;
    } catch {
      return null;
    }
  }

  async set(session: UserSession): Promise<void> {
    const updated: UserSession = { ...session, updatedAt: Date.now() };
    await this.redis.set(
      `${this.prefix}${session.phone}`,
      JSON.stringify(updated),
      'EX',
      SESSION_TTL_SECONDS
    );
  }

  async delete(phone: string): Promise<void> {
    await this.redis.del(`${this.prefix}${phone}`);
  }
}

export function createSessionStore(redis?: Redis): SessionStore {
  return redis ? new RedisSessionStore(redis) : new MemorySessionStore();
}
