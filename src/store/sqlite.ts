import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

export function openPromoBotDb(storageDir = config.STORAGE_DIR): DatabaseSync {
  fs.mkdirSync(storageDir, { recursive: true });
  const dbPath = path.join(storageDir, 'promobot.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS brand_profiles (
      phone TEXT PRIMARY KEY,
      business_name TEXT NOT NULL,
      business_category TEXT NOT NULL,
      display_phone TEXT NOT NULL,
      accent_color TEXT,
      logo_path TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS processed_messages (
      message_id TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_usage (
      phone TEXT NOT NULL,
      day_key TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (phone, day_key)
    );

    CREATE TABLE IF NOT EXISTS meta_ad_connections (
      phone TEXT PRIMARY KEY,
      meta_user_id TEXT,
      access_token TEXT NOT NULL,
      ad_account_id TEXT NOT NULL,
      ad_account_name TEXT NOT NULL,
      ad_account_currency TEXT NOT NULL,
      page_id TEXT NOT NULL,
      page_name TEXT NOT NULL,
      page_access_token TEXT,
      instagram_actor_id TEXT,
      connected_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta_oauth_states (
      state TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta_billing_tokens (
      token TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);

  return db;
}
