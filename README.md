# PromoBot by NuskAI

WhatsApp-first AI creative studio built by [NuskAI](https://nuskai.dev) that lets local businesses (car dealers, real estate agents, contractors, and retailers) turn raw phone photos into agency-grade social media graphics and promo videos.

## Features
- **Telegram-Style WhatsApp Navigation:** Interactive Reply Buttons and List Messages with persistent `[Main Menu]` navigation.
- **Required Business Profile Onboarding:** Collects Business Name, Category, Display Phone, Primary/Secondary Brand Color, and optional Brand Logo before generating creatives.
- **Dynamic AI Creative Studio:** Uses OpenRouter (`google/gemma-4-31b-it:free`) to extract listing copy, parse custom user directives (e.g., *"no price tag"*, *"sunset background"*), and generate 4 social graphics (`google/gemini-3.1-flash-lite-image`) preserving the exact source photo & brand logo.
- **AI Promo Videos (5s–15s) + Native AI Audio:** Accepts 1–5 photos of the same item and generates 5s, 10s, or 15s 720p videos via `x-ai/grok-imagine-video-1.5-lite` with native AI audio or muted output.
- **Production Guards:** HMAC-SHA256 webhook verification, message deduplication, per-user daily generation limits, and automatic cleanup of temporary media.

## Architecture & Storage
| Data | Storage (Local / Single VPS) | Storage (Container PaaS / Scaled) |
| :--- | :--- | :--- |
| **Business Profiles** | Built-in SQLite (`node:sqlite`) | Redis (`REDIS_URL`) |
| **Brand Logos (`logos/`)** | Local `storage/logos/` | Cloudflare R2 (`R2_*`) |
| **Temp Photos & Outputs** | Local `storage/uploads` & `outputs` (auto-cleaned) | Local ephemeral disk (auto-cleaned) |
| **Sessions & Job Queue** | In-memory (30m TTL) | Redis + BullMQ (`REDIS_URL`) |

## Quick Start (Local Dev)
1. **Prerequisites:** Node.js `22.5+` (or `24/26`) and `ffmpeg` on `PATH`.
2. **Install & configure:**
   ```bash
   npm install
   cp .env.example .env
   ```
   Fill in `WHATSAPP_*` and `OPENROUTER_API_KEY` in `.env`.
3. **Run dev server:**
   ```bash
   npm run dev
   ```
4. **Verify typecheck, build & tests:**
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
5. **Preview AI creatives locally (uses `OPENROUTER_API_KEY`):**
   ```bash
   npx tsx src/scripts/testTemplates.ts --with-video
   ```

## Deployment
- **JustRunMyApp / Docker PaaS:** Deploy using the included `Dockerfile` (includes Node 22 + `ffmpeg`). Set `REDIS_URL` and `R2_*` env vars so profiles, sessions, and logos persist across deployments.
- **Hostinger VPS (Ubuntu):** Install Node 22 + `ffmpeg` + `redis-server` (optional), run `npm ci && npm run build && npm start` behind PM2 + Nginx/Caddy HTTPS.

## WhatsApp Cloud API Troubleshooting (`#131037` Display Name Error)

If Meta returns `(#131037) WhatsApp provided number needs display name approval before message can be sent`—even after receiving an approval email:

1. **Verify `WHATSAPP_PHONE_NUMBER_ID` in `.env`:** Ensure it matches the exact Phone Number ID shown in WhatsApp Manager for your active `+1 555` / business number.
2. **Check Display Name & Verification Status via Graph API (PowerShell):**
   ```powershell
   Invoke-RestMethod -Uri "https://graph.facebook.com/v21.0/<PHONE_NUMBER_ID>?fields=verified_name,name_status,new_name_status,code_verification_status" -Headers @{ Authorization = "Bearer <WHATSAPP_TOKEN>" }
   ```
3. **Activate the Certificate via `/register`:**
   On Cloud API virtual numbers, an approved name certificate often needs an explicit `/register` call (with your 6-digit two-step verification PIN) to go live:
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://graph.facebook.com/v21.0/<PHONE_NUMBER_ID>/register" -Headers @{ Authorization = "Bearer <WHATSAPP_TOKEN>"; "Content-Type" = "application/json" } -Body '{"messaging_product":"whatsapp","pin":"123456"}'
   ```
   You are ready when `code_verification_status` is `VERIFIED`, `name_status` is `APPROVED` or `AVAILABLE_WITHOUT_REVIEW`, and `/register` returns `success: True`. *(Note: Editing the display name again resets it to `Pending` for a new review.)*

### Meta Display Name Naming Guidelines
- **Match your Business Portfolio or website:** Using `<Product> by <Company>` (e.g., `PromoBot by NuskAI`) is allowed only when your Meta Business Portfolio and public website (`https://nuskai.dev`) clearly show the connection.
- **Use proper Title Case:** Avoid all-lowercase brand names (e.g., use `NuskAI`, not `nuskai`).
- **Avoid restricted elements:** No generic standalone terms (`AI Bot`, `Marketing Store`), all-caps (`PROMOBOT`), emojis, URLs (`.dev`/`.com`), the word `WhatsApp`, or promotional slogans.
