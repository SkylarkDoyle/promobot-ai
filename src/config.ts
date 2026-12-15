import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const stripInvisible = (v: string) =>
  v.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').trim();

const optionalStr = z
  .string()
  .optional()
  .transform((v) => {
    if (!v) return undefined;
    const cleaned = stripInvisible(v);
    return cleaned.length > 0 ? cleaned : undefined;
  });

const cleanStr = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v) => stripInvisible(v));

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PUBLIC_BASE_URL: optionalStr,
  RENDER_EXTERNAL_URL: optionalStr,

  WHATSAPP_API_VERSION: cleanStr('v21.0'),
  WHATSAPP_TOKEN: cleanStr(''),
  WHATSAPP_PHONE_NUMBER_ID: cleanStr(''),
  WHATSAPP_VERIFY_TOKEN: cleanStr('promobot-verify'),
  WHATSAPP_APP_SECRET: cleanStr(''),

  META_APP_ID: optionalStr,
  META_APP_SECRET: optionalStr,
  META_LOGIN_CONFIG_ID: cleanStr('1698780678326128'),
  META_OAUTH_REDIRECT_URI: optionalStr,

  OPENROUTER_API_KEY: z.string().default(''),
  OPENROUTER_LLM_MODEL: z.string().default('google/gemma-4-31b-it:free'),
  OPENROUTER_IMAGE_MODEL: z.string().default('google/gemini-3.1-flash-lite-image'),
  OPENROUTER_IMAGE_FALLBACK_MODEL: optionalStr.default('qwen/qwen-image-2.1-turbo'),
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
