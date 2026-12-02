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
      accent_color TEXT NOT NULL,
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
  `);

  return db;
}
