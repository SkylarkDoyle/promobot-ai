import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const optionalStr = z
  .string()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined));

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PUBLIC_BASE_URL: optionalStr,
  RENDER_EXTERNAL_URL: optionalStr,

  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  WHATSAPP_TOKEN: z.string().default(''),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
  WHATSAPP_VERIFY_TOKEN: z.string().default('promobot-verify'),
  WHATSAPP_APP_SECRET: z.string().default(''),

  META_APP_ID: optionalStr,
  META_APP_SECRET: optionalStr,
  META_LOGIN_CONFIG_ID: z.string().default('1698780678326128'),
  META_OAUTH_REDIRECT_URI: optionalStr,

  OPENROUTER_API_KEY: z.string().default(''),
  OPENROUTER_LLM_MODEL: z.string().default('google/gemma-4-31b-it:free'),
  OPENROUTER_IMAGE_MODEL: z.string().default('google/gemini-3.1-flash-lite-image'),
  OPENROUTER_VIDEO_MODEL: z.string().default('x-ai/grok-imagine-video-1.5-lite'),
  MAX_VIDEO_DURATION_SECONDS: z.coerce.number().int().min(5).max(15).default(15),
  OPENROUTER_APP_URL: z.string().default('https://nuskai.dev'),
  OPENROUTER_APP_NAME: z.string().default('PromoBot AI by nuskai'),
  WELCOME_IMAGE_URL: optionalStr.default('https://pub-2fc5ff86667c4cb292f866c550afb867.r2.dev/promobot-ai-profile.png'),

  DAILY_GENERATION_LIMIT: z.coerce.number().int().positive().default(15),
  TEMP_MEDIA_TTL_HOURS: z.coerce.number().positive().default(4),

  REDIS_URL: optionalStr,

  R2_ACCOUNT_ID: optionalStr,
  R2_ACCESS_KEY_ID: optionalStr,
  R2_SECRET_ACCESS_KEY: optionalStr,
  R2_BUCKET_NAME: optionalStr,

  STORAGE_DIR: z.string().default('./storage'),
  ASSETS_DIR: z.string().default('./assets'),
  FFMPEG_PATH: optionalStr,
  FFPROBE_PATH: optionalStr,
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

export const config = {
  ...raw,
  STORAGE_DIR: path.resolve(process.cwd(), raw.STORAGE_DIR),
  ASSETS_DIR: path.resolve(process.cwd(), raw.ASSETS_DIR),
  FONTS_DIR: path.resolve(process.cwd(), raw.ASSETS_DIR, 'fonts'),
  AUDIO_DIR: path.resolve(process.cwd(), raw.ASSETS_DIR, 'audio'),
  R2_ENABLED: Boolean(
    raw.R2_ACCOUNT_ID && raw.R2_ACCESS_KEY_ID && raw.R2_SECRET_ACCESS_KEY && raw.R2_BUCKET_NAME
  ),
  SHARE_BASE_URL: raw.PUBLIC_BASE_URL ?? raw.RENDER_EXTERNAL_URL,
  EFFECTIVE_META_APP_SECRET: raw.META_APP_SECRET ?? (raw.WHATSAPP_APP_SECRET || undefined),
  EFFECTIVE_META_REDIRECT_URI:
    raw.META_OAUTH_REDIRECT_URI ??
    ((raw.PUBLIC_BASE_URL ?? raw.RENDER_EXTERNAL_URL)
      ? `${(raw.PUBLIC_BASE_URL ?? raw.RENDER_EXTERNAL_URL)!.replace(/\/+$/, '')}/auth/meta/callback`
      : undefined),
} as const;

export type AppConfig = typeof config;
