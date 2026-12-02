# Product Requirements Document (PRD): PromoBot by NuskAI

**Version:** 1.1  
**Last Updated:** 2026-12-02  
**Owner:** [NuskAI](https://nuskai.dev)

---

## 1. Introduction

### Purpose
**PromoBot** is a WhatsApp-first AI creative and marketing studio built for local SMBs (car dealers, real estate agents, building contractors, and retailers). It eliminates the need for graphic designers or complex ad dashboards by letting business owners turn raw phone photos into agency-grade social media posts, 5-second promo videos, and Meta ad campaigns directly inside WhatsApp.

### Phased Scope
- **V1 — AI Creative Studio MVP (✅ Live / Implemented):**
  - **In Scope:** Meta WhatsApp Cloud API webhook + Telegram-style interactive navigation, mandatory 1-time Business Profile onboarding (with optional logo upload), custom creative directives (*"no price tag"*, custom scenes/motion), 4-style social graphic generation (`Nano Banana 2 Lite`), 5s AI promo video (`tbc/mischief-1`) with AI-matched mood music or muted output, webhook deduplication, and daily rate limits.
  - **Out of Scope for V1:** Meta Ads campaign launching, Facebook Page creation/linking, and Flutterwave payments.
- **V2 — Meta Page & Ads Studio (📅 Next):**
  - **In Scope:** Seamless Facebook Page & Meta Ad Account connection via Facebook Login for Business (OAuth), Click-to-WhatsApp ad cost & reach estimator, direct Marketing API campaign launch, Meta Ads MCP Server integration for conversational performance insights/optimization, and a **`[Let a Specialist Handle It]`** managed-launch path for non-technical users.
- **V3 — Monetization & Flutterwave Billing (🧊 Backlog / Last Phase):**
  - **In Scope:** Flutterwave hosted checkout links + `charge.success` webhook fulfillment for Pro subscriptions, AI image/video credit top-ups, and pre-funded ad spend (+ platform service fee).

---

## 2. Product Concept

### Overview
Non-technical SMBs already run their businesses on WhatsApp. PromoBot meets them there with zero app downloads and minimal typing: every step uses WhatsApp Reply Buttons (2–3 choices) and List Messages (4–10 choices), with a persistent `[Main Menu]` button and `"menu"`/`"reset"` text fallback.

### Target Personas
1. **Auto Dealer (e.g., Lagos/Abuja):** Snaps a car on the lot, types *"2019 Lexus RX 350, foreign used, 42M, Lekki"*, and receives 4 ready-to-post Instagram/WhatsApp Status graphics + caption in under 30 seconds.
2. **Real Estate Agent:** Uploads property photos, adds *"no price tag"* for luxury listings or keeps the price badge, and launches a local Click-to-WhatsApp ad targeting nearby buyers.
3. **Building Contractor / Local Retailer:** Generates quick 5-second AI showcase videos with mood-matched background music for WhatsApp Status.

### User Workflows (V1 + V2/V3)
1. **Onboarding (First Contact):** Welcome guide (benefits-focused) → Business Name → Category → Display Phone → Primary/Secondary Brand Color (10-item List) → Optional Logo Upload.
2. **Creative Studio:** Send Photo → Enter Item Details → Optional Custom Prompt (`[Continue Default]` / `[Add Custom Prompt]`) → Choose Format (`[4 Social Posts]`, `[1 Quick Post]`, `[5s AI Video]`) → Audio choice for video (`[Add AI Music]` / `[No Sound]`) → Delivery with `[Regenerate]` and `[New Post]`.
3. **Ad Launch (V2):** Tap `[Advertise This]` → Pick Target City & Daily Budget → View Estimated Reach & Cost → Choose `[Connect Meta Account]` (OAuth) or `[Let a Specialist Handle It]` → Launch / Ops Handoff.
4. **Billing (V3):** Tap `[Upgrade / Add Credits]` → Pay via Flutterwave Checkout Link → Instant credit/subscription activation via webhook.

### High-Level System Architecture

```mermaid
flowchart LR
    WA["WhatsApp Cloud API<br/>(Meta Webhook)"] -->|"HMAC-SHA256 + 200 OK"| Server["Fastify Backend<br/>(Deduplication + Rate Limit)"]
    Server --> State["Bot State Machine<br/>(Sessions + Brand Profiles)"]
    State --> Queue["Job Queue<br/>(In-Memory / BullMQ + Redis)"]
    Queue --> OR["OpenRouter API<br/>(LLM + Nano Banana 2 Lite + Grok Video 5-15s)"]
    State --> Store["SQLite / Redis + Cloudflare R2 (Logos)"]
    State -.->|"V2"| MetaAds["Meta Marketing API &<br/>Ads MCP Server"]
    State -.->|"V3"| Flw["Flutterwave Checkout +<br/>Webhook Fulfillment"]
```

---

## 3. Functional Requirements

| ID | Version | Feature | Description | Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **FR001** | V1 | Webhook Security & Ack | Verify `GET /webhook` challenge and `POST /webhook` `X-Hub-Signature-256` HMAC; respond `200 OK` immediately. | Invalid signatures return `401`; valid payloads return `200` in `<100ms` before async processing. |
| **FR002** | V1 | Mandatory Brand Onboarding | Require first-time users to complete Business Name, Category, Phone, Color (10-color List), and optional Logo before generating creatives. | Users without a saved `BrandProfile` are routed to `BRAND_SETUP_NAME` on first message and saved to SQLite/Redis on completion. |
| **FR003** | V1 | Profile Management & Navigation | Provide `[Brand Profile]` edit List Message and persistent `[Main Menu]` buttons across intermediate steps. | Tapping `[Main Menu]` or typing `"menu"`/`"reset"` returns user to `IDLE` Main Menu from any state. |
| **FR004** | V1 | LLM Extraction & Custom Prompts | Extract structured copy + parse custom directives (`no price tag`, `no logo`, custom scene/motion) via `google/gemma-4-31b-it:free`. | `"no price tag"` sets `visual_preferences.showPrice = false`; fallback parser works if OpenRouter LLM is rate-limited. |
| **FR005** | V1 | 4-Style Social Graphics | Generate 1 or 4 aspect-ratio-aware graphics (`1:1`, `4:5`, `9:16`) via `google/gemini-3.1-flash-lite-image` preserving source photo + optional logo. | Reference photo & uploaded logo are passed in `input_references`; price badge is omitted when `showPrice === false`. |
| **FR006** | V1 | 5–15s Multi-Photo AI Video | Generate 5s, 10s, or 15s AI video from 1–5 same-subject photos via `x-ai/grok-imagine-video-1.5-lite` with `[AI Audio]` or `[No Sound]`. | Supports 1–5 photos in `AWAITING_PHOTOS`, `5s`/`10s`/`15s` duration choice, and passes `generate_audio: true/false`. |
| **FR006b** | V1 | Slash Commands & Icebreakers | Support WhatsApp `/menu`, `/post`, `/video`, `/brand`, `/help`, `/reset` and Icebreaker starters. | All 6 slash commands and 3 Icebreakers route cleanly while still enforcing Brand Profile onboarding for new users. |
| **FR007** | V1 | Deduplication & Quotas | Ignore duplicate `messageId` webhook retries and enforce `DAILY_GENERATION_LIMIT` per phone number. | Duplicate `messageId` is skipped; exceeding daily limit notifies user without enqueuing a job. |
| **FR008** | V2 | Ad Cost & Reach Estimator | Allow users to select a creative, target city, and daily budget to preview Click-to-WhatsApp campaign cost. | Bot returns itemized daily/total budget and estimated reach before any Meta ad creation or payment. |
| **FR009** | V2 | Self-Serve Meta OAuth Connect | Connect user's own Facebook Page & Ad Account via Facebook Login for Business (`config_id`) with isolated ad account IDs. | Stores user-scoped `page_id` and `ad_account_id`; never mixes unrelated clients on a single shared ad account. |
| **FR010** | V2 | Managed Ads Specialist Path | Offer `[Let a Specialist Handle It]` when users lack an ad account or prefer hands-off setup. | Collects creative, city, and budget, then dispatches a structured brief to NuskAI ops channel (Telegram/Slack/admin). |
| **FR011** | V2 | Ads MCP Server Analytics | Connect Meta Ads MCP Server (`https://mcp.facebook.com/ads`) with read/budget rules for conversational reporting. | Users can ask for campaign spend, clicks, and cost-per-message in WhatsApp; MCP rules block unauthorized budget spikes. |
| **FR012** | V3 | Flutterwave Billing & Credits | Generate dynamic Flutterwave checkout links for Pro plans, AI credit packs, and pre-funded ad spend. | `charge.success` webhook verifies Flutterwave signature, credits user balance/plan, and notifies user on WhatsApp. |

---

## 4. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Performance / Latency** | `POST /webhook` must acknowledge Meta within `<200ms` (async worker handles AI & FFmpeg jobs). |
| **Reliability** | Webhook deduplication prevents duplicate OpenRouter spend on Meta retries; BullMQ provides job retries when `REDIS_URL` is configured. |
| **Security** | Constant-time `X-Hub-Signature-256` verification; all API keys (`WHATSAPP_TOKEN`, `OPENROUTER_API_KEY`, `R2_*`, `FLW_SECRET_KEY`) strictly in `.env`. |
| **Storage Lifecycle** | Permanent storage for `brand_profiles` (SQLite/Redis) and `logos/` (Cloudflare R2 or local); temporary `uploads/` and `outputs/` auto-cleaned after `TEMP_MEDIA_TTL_HOURS`. |
| **Success Metrics (KPIs)** | Onboarding completion rate (`>80%`), time-to-first-post (`<45s`), and V2 ad-estimator-to-launch conversion rate. |

---

## 5. Constraints & Edge Cases

- **Dependencies & Quotas:**
  - Meta WhatsApp Cloud API requires an approved Display Name (`#131037` otherwise) and limits Reply Buttons to 3 (20 chars) and List rows to 10 (24/72 chars).
  - Meta Marketing API & Ads MCP Server (`ads_management`, `ads_mcp_management`) require Advanced Access App Review for managing external client accounts.
  - OpenRouter free LLM tiers (`:free`) may return `429` rate limits; deterministic fallback extraction must remain active.
- **Ban Isolation & Data Safeguards:**
  - Never run multiple unrelated clients on one shared Meta Ad Account; each client connects their own Ad Account (or an isolated Business Portfolio sub-account).
  - Never commit `.env`, `storage/`, or `*.db` files containing user phone numbers or tokens.
