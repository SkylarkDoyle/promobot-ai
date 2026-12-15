import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';
import { BotHandler } from '../src/bot/handler.js';
import { BOT_ACTIONS } from '../src/bot/messages.js';
import type { JobQueue } from '../src/queue/queue.js';
import { OpenRouterService, openRouterService } from '../src/services/openrouter.js';
import { whatsappClient } from '../src/services/whatsapp.js';
import { SqliteGuardStore } from '../src/store/guardStore.js';
import { SqliteMetaAdsStore } from '../src/store/metaAdsStore.js';
import { SqliteProfileStore } from '../src/store/profileStore.js';
import { MemorySessionStore } from '../src/store/sessionStore.js';
import { openPromoBotDb } from '../src/store/sqlite.js';
import type { MediaJobPayload } from '../src/types/media.js';
import { parseWebhookEvents } from '../src/webhook/parser.js';

describe('PromoBot Core Unit & E2E Flow Tests', () => {
  const tmpDir = path.join(os.tmpdir(), `promobot-test-${Date.now()}`);
  const db = openPromoBotDb(tmpDir);

  after(async () => {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  function setupBotMocks(enqueued: MediaJobPayload[]) {
    const sentMessages: string[] = [];
    mock.method(whatsappClient, 'sendText', async (_to: string, body: string) => {
      sentMessages.push(body);
    });
    mock.method(whatsappClient, 'sendReplyButtons', async (_to: string, body: string) => {
      sentMessages.push(body);
    });
    mock.method(whatsappClient, 'sendListMessage', async (_to: string, body: string) => {
      sentMessages.push(body);
    });
    mock.method(whatsappClient, 'downloadMedia', async (mediaId: string) => ({
      buffer: Buffer.from(`fake-image-${mediaId}`),
      mimeType: 'image/jpeg',
    }));
    mock.method(
      openRouterService,
      'extractItemDetails',
      async (raw: string, brand?: { businessName: string }, custom?: string) =>
        (
          openRouterService as unknown as {
            fallbackExtract: (
              r: string,
              b?: string,
              c?: string
            ) => ReturnType<OpenRouterService['extractItemDetails']>;
          }
        ).fallbackExtract(raw, brand?.businessName, custom)
    );

    const sessions = new MemorySessionStore();
    const profiles = new SqliteProfileStore(db);
    const guards = new SqliteGuardStore(db);
    const queue: JobQueue = {
      async enqueue(job) {
        enqueued.push(job);
      },
      async close() {},
    };

    const handler = new BotHandler({ sessions, profiles, queue, guards });
    return { handler, sessions, profiles, sentMessages };
  }

  it('parses Meta webhook text, button, and list events', () => {
    const events = parseWebhookEvents({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'waba-1',
          changes: [
            {
              field: 'messages',
              value: {
                contacts: [{ wa_id: '2348000000000', profile: { name: 'Ada' } }],
                messages: [
                  {
                    from: '2348000000000',
                    id: 'msg-1',
                    timestamp: '1700000000',
                    type: 'text',
                    text: { body: '  /post  ' },
                  },
                  {
                    from: '2348000000000',
                    id: 'msg-2',
                    timestamp: '1700000001',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: BOT_ACTIONS.POST, title: 'Create Social Post' },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    assert.equal(events.length, 2);
    assert.equal(events[0].kind, 'text');
    if (events[0].kind === 'text') assert.equal(events[0].text, '/post');
    assert.equal(events[1].kind, 'button');
  });

  it('persists brand profiles in SQLite', async () => {
    const profiles = new SqliteProfileStore(db);
    await profiles.set({
      phone: '2348011111111',
      businessName: 'Apex Autos',
      businessCategory: 'Car Dealership',
      displayPhone: '+234 801 111 1111',
      accentColor: '#D4AF37',
      logoPath: 'r2://logos/apex.png',
      updatedAt: Date.now(),
    });

    const loaded = await profiles.get('2348011111111');
    assert.ok(loaded);
    assert.equal(loaded.businessName, 'Apex Autos');
    assert.equal(loaded.logoPath, 'r2://logos/apex.png');
  });

  it('deduplicates message IDs and enforces daily quota in SQLite', async () => {
    const guards = new SqliteGuardStore(db);
    assert.equal(await guards.claimMessage('wamid.abc'), true);
    assert.equal(await guards.claimMessage('wamid.abc'), false);

    const q1 = await guards.consumeDailyQuota('2348022222222', 2);
    const q2 = await guards.consumeDailyQuota('2348022222222', 2);
    const q3 = await guards.consumeDailyQuota('2348022222222', 2);

    assert.equal(q1.allowed, true);
    assert.equal(q2.allowed, true);
    assert.equal(q3.allowed, false);

    // Weighted credit check (e.g., 4 Social Posts vs 1 Quick Post)
    const phone2 = '2348099999999';
    assert.equal((await guards.getRemainingQuota(phone2, 5)).remaining, 5);
    const w1 = await guards.consumeDailyQuota(phone2, 5, 4);
    assert.equal(w1.allowed, true);
    assert.equal(w1.remaining, 1);

    const w2 = await guards.consumeDailyQuota(phone2, 5, 3);
    assert.equal(w2.allowed, false);
    assert.equal(w2.remaining, 1);

    const w3 = await guards.consumeDailyQuota(phone2, 5, 1);
    assert.equal(w3.allowed, true);
    assert.equal(w3.remaining, 0);
  });

  it('parses "no price tag", logoPosition, and music-only vs voiceover directives in fallback extractor', async () => {
    const svc = new OpenRouterService();
    const fallback = (
      svc as unknown as {
        fallbackExtract: (
          raw: string,
          biz?: string,
          custom?: string
        ) => ReturnType<OpenRouterService['extractItemDetails']>;
      }
    ).fallbackExtract;

    const noVo = await fallback('2019 Lexus RX 350, Lekki', 'Apex Autos', 'no price tag, sunset beach');
    assert.equal(noVo.visual_preferences.showPrice, false);
    assert.equal(noVo.visual_preferences.showPhone, true);
    assert.equal(noVo.visual_preferences.includeVoiceover, false);
    assert.equal(noVo.visual_preferences.logoPosition, 'top-right');

    const withVo = await fallback(
      '2019 Lexus RX 350, 42M, Lekki',
      'Apex Autos',
      'logo top-left, no phone, add voiceover'
    );
    assert.equal(withVo.visual_preferences.logoPosition, 'top-left');
    assert.equal(withVo.visual_preferences.showPhone, false);
    assert.equal(withVo.visual_preferences.includeVoiceover, true);
    assert.ok(withVo.visual_preferences.voiceoverScript.includes('2019 Lexus RX 350'));
  });

  it('enforces brand onboarding first even on slash/icebreaker, then handles slash commands and 1-5 photo 15s AI video', async () => {
    const enqueued: MediaJobPayload[] = [];
    const { handler, sessions, profiles, sentMessages } = setupBotMocks(enqueued);
    const phone = '2348099999999';

    // 1. First-visit request_welcome or Icebreaker triggers brand setup first
    await handler.handleEvents([{ kind: 'welcome', from: phone, messageId: 'm0' }]);
    assert.equal((await sessions.get(phone))?.state, 'BRAND_SETUP_NAME');

    // Duplicate m0 ignored
    await handler.handleEvents([{ kind: 'welcome', from: phone, messageId: 'm0' }]);
    assert.equal((await sessions.get(phone))?.state, 'BRAND_SETUP_NAME');

    // Complete onboarding
    await handler.handleEvents([{ kind: 'text', from: phone, messageId: 'm2', text: 'Apex Autos' }]);
    await handler.handleEvents([{ kind: 'text', from: phone, messageId: 'm3', text: 'Cars' }]);
    await handler.handleEvents([
      { kind: 'text', from: phone, messageId: 'm4', text: '+2348099999999' },
    ]);
    await handler.handleEvents([
      { kind: 'list', from: phone, messageId: 'm5', id: BOT_ACTIONS.COLOR_SKIP, title: 'Skip (Auto Colors)' },
    ]);
    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'm6', id: BOT_ACTIONS.LOGO_SKIP, title: 'Skip Logo' },
    ]);
    assert.equal((await profiles.get(phone))?.businessName, 'Apex Autos');
    assert.equal((await profiles.get(phone))?.accentColor, undefined);

    // 2. Test /help and Icebreaker "Set up my business brand" -> BRAND_MENU
    await handler.handleEvents([{ kind: 'text', from: phone, messageId: 'm7', text: '/help' }]);
    assert.ok(sentMessages.some((m) => m.includes('How PromoBot by NuskAI Works')));

    await handler.handleEvents([
      { kind: 'text', from: phone, messageId: 'm8', text: 'Set up my business brand' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'BRAND_MENU');

    // 3. Test /video slash command -> upload 3 photos (up to 5 allowed) -> custom prompt -> 15s AI Video with AI Audio
    await handler.handleEvents([{ kind: 'text', from: phone, messageId: 'm9', text: '/video' }]);
    assert.equal((await sessions.get(phone))?.state, 'AWAITING_PHOTOS');

    for (let i = 1; i <= 3; i++) {
      await handler.handleEvents([
        { kind: 'image', from: phone, messageId: `img-${i}`, mediaId: `media-${i}` },
      ]);
    }
    assert.equal((await sessions.get(phone))?.photos.length, 3);

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'm10', id: BOT_ACTIONS.PHOTOS_DONE, title: 'Done' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'AWAITING_DETAILS');

    await handler.handleEvents([
      { kind: 'text', from: phone, messageId: 'm11', text: '2019 Lexus RX 350, 42M, Lekki' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'AWAITING_CUSTOM_PROMPT_CHOICE');

    // Add custom prompt BEFORE generating
    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'm12', id: BOT_ACTIONS.PROMPT_CUSTOM, title: 'Add Custom' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'AWAITING_CUSTOM_PROMPT_TEXT');

    await handler.handleEvents([
      { kind: 'text', from: phone, messageId: 'm13', text: 'no price tag, slow 360 orbit' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'CHOOSE_POST_FORMAT');

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'm14', id: BOT_ACTIONS.POST_VIDEO_AI, title: 'AI Video' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'CHOOSE_VIDEO_DURATION');

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'm15', id: BOT_ACTIONS.VID_DUR_15, title: '15s Clip' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'CHOOSE_VIDEO_AUDIO');

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'm16', id: BOT_ACTIONS.VID_AUDIO_AI, title: 'AI Audio' },
    ]);

    assert.equal(enqueued.length, 1);
    assert.equal(enqueued[0].type, 'ai-video');
    if (enqueued[0].type === 'ai-video') {
      assert.equal(enqueued[0].photoPaths.length, 3);
      assert.equal(enqueued[0].durationSeconds, 15);
      assert.equal(enqueued[0].generateAudio, true);
      assert.equal(enqueued[0].details.visual_preferences.showPrice, false);
    }

    // 4. Test /reset -> IDLE
    await handler.handleEvents([{ kind: 'text', from: phone, messageId: 'm17', text: '/reset' }]);
    assert.equal((await sessions.get(phone))?.state, 'IDLE');
  });

  it('stores Meta OAuth state/connections and routes Promote FB & IG flow', async () => {
    const metaAds = new SqliteMetaAdsStore(db);
    const phone = '2348055555555';

    const state = await metaAds.createOAuthState(phone);
    assert.equal(await metaAds.consumeOAuthState(state), phone);
    assert.equal(await metaAds.consumeOAuthState(state), null);

    const billingToken = await metaAds.createBillingToken(phone);
    assert.equal(await metaAds.getBillingTokenPhone(billingToken), phone);
    await metaAds.deleteBillingToken(billingToken);
    assert.equal(await metaAds.getBillingTokenPhone(billingToken), null);

    await metaAds.setConnection({
      phone,
      metaUserId: 'fb_user_1',
      accessToken: 'tok_123',
      adAccountId: 'act_111',
      adAccountName: 'Apex Ads',
      adAccountCurrency: 'NGN',
      pageId: 'page_222',
      pageName: 'Apex Autos Lekki',
      instagramActorId: 'ig_333',
      connectedAt: Date.now(),
    });

    const loaded = await metaAds.getConnection(phone);
    assert.equal(loaded?.pageName, 'Apex Autos Lekki');

    const sessions = new MemorySessionStore();
    const profiles = new SqliteProfileStore(db);
    const guards = new SqliteGuardStore(db);
    const queue: JobQueue = { async enqueue() {}, async close() {} };
    const handler = new BotHandler({ sessions, profiles, queue, guards, metaAds });

    await profiles.set({
      phone,
      businessName: 'Apex Autos Lekki',
      businessCategory: 'automotive',
      displayPhone: '+2348055555555',
      updatedAt: Date.now(),
    });
    await sessions.set({
      phone,
      state: 'IDLE',
      photos: [],
      lastGeneratedMedia: {
        filePath: '/tmp/post.png',
        mimeType: 'image/png',
        headline: '2019 Lexus RX 350',
        caption: 'Clean 2019 Lexus RX 350 in Lekki',
      },
      updatedAt: Date.now(),
    });

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'ad1', id: BOT_ACTIONS.PROMOTE_AD, title: 'Promote FB & IG' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'AD_CHOOSE_CITY');

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'ad2', id: BOT_ACTIONS.AD_CITY_LAGOS, title: 'Lagos' },
    ]);
    assert.equal((await sessions.get(phone))?.state, 'AD_CHOOSE_BUDGET');

    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'ad3', id: BOT_ACTIONS.AD_BUDGET_5K, title: '₦5k/day · 3 Days' },
    ]);
    const finalSession = await sessions.get(phone);
    assert.equal(finalSession?.state, 'AD_CONFIRM_LAUNCH');
    assert.equal(finalSession?.adDraft?.city, 'Lagos');
    assert.equal(finalSession?.adDraft?.dailyBudgetNgn, 5000);

    // Unlink / switch Meta Ad Account inside WhatsApp
    await handler.handleEvents([
      { kind: 'button', from: phone, messageId: 'ad4', id: BOT_ACTIONS.AD_DISCONNECT, title: 'Switch / Unlink' },
    ]);
    assert.equal(await metaAds.getConnection(phone), null);
    assert.equal((await sessions.get(phone))?.state, 'AD_CONNECT_CHOICE');

    await metaAds.deleteByMetaUserId('fb_user_1');
    assert.equal(await metaAds.getConnection(phone), null);
  });
});
