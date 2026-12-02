# Development Plan: PromoBot by NuskAI

**Version:** 1.1  
**Last Updated:** 2026-12-02  
**Website:** [https://nuskai.dev](https://nuskai.dev)

---

## 1. Technical Stack

- **Backend Runtime:** Node.js `22+` + TypeScript (`ES2022` / `NodeNext`) + Fastify `5.x` + Zod `3.x`
- **AI & Media Processing:**
  - LLM Extraction & Art Direction: OpenRouter (`google/gemma-4-31b-it:free`)
  - Image Generation: OpenRouter (`google/gemini-3.1-flash-lite-image`)
  - Video Generation: OpenRouter (`x-ai/grok-imagine-video-1.5-lite`, 5–15s, 1–5 photos, native `generate_audio`)
  - Media Normalization: `sharp`
- **Database & State:**
  - Local / Single VPS: Built-in SQLite (`node:sqlite` `DatabaseSync` → `storage/promobot.db`) + In-memory 30m TTL sessions
  - Scaled / PaaS: Redis (`ioredis`) for sessions, profiles, dedup, and quotas
- **Storage:**
  - Permanent Logos: Cloudflare R2 (`@aws-sdk/client-s3`) when `R2_*` env vars are set, or local `storage/logos/`
  - Temporary Media: Local `storage/uploads/`, `storage/outputs/`, `storage/tmp/` with periodic TTL cleanup
- **Orchestration & Deployment:** In-memory async queue (local) / BullMQ + Redis (production), `Dockerfile` (`node:22-slim` + `ffmpeg`), GitHub Actions CI (`.github/workflows/ci.yml`), deployable to **JustRunMyApp** or **Hostinger VPS**.

---

## 2. Database Schema Design

### Entity-Relationship Diagram

```mermaid
erDiagram
    BRAND_PROFILES {
        string phone PK
        string business_name
        string business_category
        string display_phone
        string accent_color
        string logo_path
        int updated_at
    }
    PROCESSED_MESSAGES {
        string message_id PK
        int expires_at
    }
    DAILY_USAGE {
        string phone PK
        string day_key PK
        int count
    }
    META_CONNECTIONS {
        string phone PK
        string page_id
        string ad_account_id
        string access_token_enc
        string status
        int updated_at
    }
    AD_CAMPAIGNS {
        string id PK
        string phone FK
        string mode
        string city
        int daily_budget_minor
        int duration_days
        string meta_campaign_id
        string status
        int created_at
    }
    TRANSACTIONS {
        string tx_ref PK
        string phone FK
        string purpose
        int amount_minor
        string currency
        string status
        int created_at
    }

    BRAND_PROFILES ||--o{ DAILY_USAGE : tracks
    BRAND_PROFILES ||--o| META_CONNECTIONS : connects
    BRAND_PROFILES ||--o{ AD_CAMPAIGNS : launches
    BRAND_PROFILES ||--o{ TRANSACTIONS : pays
```

### Table Definitions
- **V1 Implemented (`src/store/sqlite.ts`):**
  - `brand_profiles`: `phone TEXT PRIMARY KEY`, `business_name TEXT`, `business_category TEXT`, `display_phone TEXT`, `accent_color TEXT`, `logo_path TEXT`, `updated_at INTEGER`
  - `processed_messages`: `message_id TEXT PRIMARY KEY`, `expires_at INTEGER`
  - `daily_usage`: `phone TEXT`, `day_key TEXT`, `count INTEGER`, `PRIMARY KEY (phone, day_key)`
- **V2 Planned (`meta_connections`, `ad_campaigns`):**
  - Stores encrypted user OAuth tokens, isolated `page_id` / `ad_account_id`, and campaign records (`self_serve` vs `specialist_managed`).
- **V3 Planned (`transactions`, `credit_balances`):**
  - Tracks Flutterwave `tx_ref` idempotency, subscription expiry, AI video/image credits, and pre-funded ad spend.

### Migration Notes
- V1 uses `CREATE TABLE IF NOT EXISTS` in `openPromoBotDb()` with `WAL` mode enabled.
- Before V2/V3 launch, add a lightweight `schema_migrations` version table so `ALTER TABLE` and new table migrations run idempotently on startup.

---

## 3. Execution Roadmap

| ID | Task | PRD Ref | Status |
| :--- | :--- | :--- | :--- |
| **1.1** | Fastify server, Meta webhook verify & HMAC-SHA256 check | [FR001] | ✅ Done |
| **1.2** | Mandatory Business Profile onboarding & Telegram-style menus | [FR002], [FR003] | ✅ Done |
| **1.3** | OpenRouter LLM extraction, custom directives & fallback parser | [FR004] | ✅ Done |
| **1.4** | Nano Banana 2 Lite 4-style social graphics + logo `input_references` | [FR005] | ✅ Done |
| **1.5** | `x-ai/grok-imagine-video-1.5-lite` 5–15s AI video (1–5 photos, native audio) | [FR006] | ✅ Done |
| **1.5b** | WhatsApp slash commands (`/menu`, `/post`, `/video`, `/brand`, `/help`, `/reset`) & Icebreakers | [FR006b] | ✅ Done |
| **1.6** | SQLite/Redis stores, R2 logo storage, dedup, quotas & temp cleanup | [FR007] | ✅ Done |
| **1.7** | Dockerfile, `.gitignore`, `README.md`, CI workflow & unit tests | — | ✅ Done |
| **2.1** | WhatsApp Ad Cost & Reach Estimator (`[Advertise This]` flow) | [FR008] | 📅 Next |
| **2.2** | Facebook Login for Business OAuth callback (`/auth/meta/callback`) | [FR009] | 📅 Next |
| **2.3** | `[Let a Specialist Handle It]` ops notification & brief packager | [FR010] | 📅 Next |
| **2.4** | Direct Click-to-WhatsApp campaign launcher + Ads MCP Server client | [FR009], [FR011] | 📅 Next |
| **3.1** | Flutterwave checkout link generator & `charge.success` webhook | [FR012] | 🧊 Backlog |
| **3.2** | Pro subscription gating, AI credit ledger & pre-funded ad spend | [FR012] | 🧊 Backlog |

---

## 4. Immediate Technical Next Steps
- Complete Meta WhatsApp Display Name approval (or switch `.env` `WHATSAPP_PHONE_NUMBER_ID` to Meta's instant Sandbox Test Number) and run a live end-to-end WhatsApp chat test.
- Design V2's `[Advertise This]` state machine extension (`AD_TARGET_CITY` → `AD_BUDGET` → `AD_SETUP_CHOICE`: `[Connect Meta Account]` vs `[Let a Specialist Handle It]`).
- Add `GET /auth/meta/callback` route to exchange Facebook Login for Business OAuth codes for Page & Ad Account IDs.
- Configure `NuskAI` Telegram/Slack webhook env var (`OPS_ALERT_WEBHOOK_URL`) for specialist-managed ad requests.

---

## 5. Quality Gates & Definition of Done
- **Build Integrity:** `npm run typecheck` and `npm run build` must exit `0` with zero TypeScript errors before marking any task `✅ Done`.
- **Verification:** `npm test` (offline unit & state-machine suite) must pass 100%; GitHub Actions CI (`.github/workflows/ci.yml`) must stay green using npm caching without calling paid APIs.
- **Environment Safety:** All secrets (`WHATSAPP_*`, `OPENROUTER_API_KEY`, `R2_*`, `META_APP_*`, `FLW_*`) strictly stored in `.env`; never committed to Git.
- **Domain Verification:**
  - Webhook HMAC signature rejection (`401`) and duplicate `messageId` suppression verified.
  - No unrelated client campaigns ever share a single Meta Ad Account.
