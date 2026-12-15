import { config } from '../config.js';
import type { JobQueue } from '../queue/queue.js';
import { openRouterService } from '../services/openrouter.js';
import { metaAdsService } from '../services/metaAds.js';
import { whatsappClient } from '../services/whatsapp.js';
import type { GuardStore } from '../store/guardStore.js';
import { mediaStorage } from '../store/mediaStorage.js';
import type { MetaAdsStore } from '../store/metaAdsStore.js';
import type { ProfileStore } from '../store/profileStore.js';
import { DEFAULT_BRAND_PROFILE } from '../store/profileStore.js';
import type { SessionStore } from '../store/sessionStore.js';
import { SOCIAL_STYLE_IDS, type MediaJobPayload } from '../types/media.js';
import type { BrandProfile, UserSession } from '../types/session.js';
import type { ParsedIncomingEvent } from '../types/whatsapp.js';
import {
  AD_BUDGET_BUTTONS,
  AD_CITY_BUTTONS,
  AD_CONFIRM_BUTTONS,
  AD_CONNECT_FALLBACK_BUTTONS,
  BACK_TO_MENU_BUTTONS,
  BOT_ACTIONS,
  BRAND_COLOR_LIST_SECTIONS,
  BRAND_COLOR_MAP,
  BRAND_EDIT_LIST_SECTIONS,
  BRAND_LOGO_BUTTONS,
  CUSTOM_PROMPT_CHOICE_BUTTONS,
  HELP_TEXT,
  MAIN_MENU_BUTTONS,
  PHOTO_CONTROLS_BUTTONS,
  POST_FORMAT_BUTTONS,
  VIDEO_AUDIO_BUTTONS,
  VIDEO_DURATION_BUTTONS,
  WELCOME_HELP_BUTTONS,
} from './messages.js';

export interface BotHandlerDeps {
  sessions: SessionStore;
  profiles: ProfileStore;
  queue: JobQueue;
  guards?: GuardStore;
  metaAds?: MetaAdsStore;
}

function createEmptySession(phone: string): UserSession {
  return {
    phone,
    state: 'IDLE',
    photos: [],
    updatedAt: Date.now(),
  };
}

function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export class BotHandler {
  constructor(private readonly deps: BotHandlerDeps) {}

  async handleEvents(events: ParsedIncomingEvent[]): Promise<void> {
    for (const event of events) {
      try {
        if (this.deps.guards) {
          const isNew = await this.deps.guards.claimMessage(event.messageId);
          if (!isNew) continue;
        }
        await this.handleEvent(event);
      } catch (err) {
        console.error(`Error handling event for ${event.from}:`, err);
        await whatsappClient
          .sendText(
            event.from,
            'Something went wrong processing your message. Type *menu* or `/menu` to start over.'
          )
          .catch(() => {});
      }
    }
  }

  private async handleEvent(event: ParsedIncomingEvent): Promise<void> {
    const phone = event.from;
    let session = (await this.deps.sessions.get(phone)) ?? createEmptySession(phone);

    if (event.kind === 'welcome') {
      session = createEmptySession(phone);
      await this.deps.sessions.set(session);
      await this.routeToMenuOrOnboarding(phone, session, event.profileName);
      return;
    }

    // Global Slash Commands & Icebreakers
    if (event.kind === 'text') {
      const normalized = event.text.trim().toLowerCase();

      if (
        normalized === '/menu' ||
        normalized === '/reset' ||
        normalized === 'menu' ||
        normalized === 'reset' ||
        normalized === 'start over'
      ) {
        session = createEmptySession(phone);
        await this.deps.sessions.set(session);
        await this.routeToMenuOrOnboarding(phone, session, event.profileName);
        return;
      }

      if (normalized === '/help') {
        await whatsappClient.sendReplyButtons(phone, HELP_TEXT, [
          { id: BOT_ACTIONS.MENU, title: 'Main Menu' },
        ]);
        return;
      }

      const isPostTrigger =
        normalized === '/post' || normalized === 'create a social media post';
      const isVideoTrigger =
        normalized === '/video' || normalized === 'make a promo video';
      const isBrandTrigger =
        normalized === '/brand' || normalized === 'set up my business brand';

      if (normalized === '/disconnect_ads' || normalized === '/unlink_ads') {
        await this.disconnectMetaAds(phone, session, event.profileName);
        return;
      }

      const isPromoteTrigger = normalized === '/promote' || normalized === '/ads';

      if (isPostTrigger || isVideoTrigger || isBrandTrigger || isPromoteTrigger) {
        const profile = await this.deps.profiles.get(phone);
        if (!profile) {
          await this.startOnboarding(phone, session, event.profileName);
          return;
        }

        if (isPromoteTrigger) {
          await this.startPromoteFlow(phone, session, event.profileName);
          return;
        }

        if (isBrandTrigger) {
          session = createEmptySession(phone);
          session.state = 'BRAND_MENU';
          await this.deps.sessions.set(session);
          await this.sendBrandMenu(phone, profile);
          return;
        }

        session = createEmptySession(phone);
        session.mode = isVideoTrigger ? 'video' : 'post';
        session.state = 'AWAITING_PHOTOS';
        await this.deps.sessions.set(session);
        await this.promptForPhotos(phone, session.mode);
        return;
      }
    }

    // Global button shortcuts
    if (event.kind === 'button') {
      if (event.id === BOT_ACTIONS.HELP) {
        await whatsappClient.sendReplyButtons(phone, HELP_TEXT, BACK_TO_MENU_BUTTONS);
        return;
      }

      if (event.id === BOT_ACTIONS.MENU || event.id === BOT_ACTIONS.CANCEL) {
        session = createEmptySession(phone);
        await this.deps.sessions.set(session);
        await this.routeToMenuOrOnboarding(phone, session, event.profileName);
        return;
      }

      if (event.id === BOT_ACTIONS.RETRY_POST) {
        if (session.photos.length > 0 && session.extractedDetails) {
          session.state = 'AWAITING_CUSTOM_PROMPT_CHOICE';
          await this.deps.sessions.set(session);
          await whatsappClient.sendReplyButtons(
            phone,
            'Before regenerating, would you like to add or update custom instructions (e.g. _"no price tag"_, _"sunset background"_, _"slow camera orbit"_) or continue with your current settings?',
            CUSTOM_PROMPT_CHOICE_BUTTONS
          );
          return;
        }
        await this.routeToMenuOrOnboarding(phone, session, event.profileName);
        return;
      }

      if (event.id === BOT_ACTIONS.PROMOTE_AD) {
        await this.startPromoteFlow(phone, session, event.profileName);
        return;
      }

      if (event.id === BOT_ACTIONS.AD_DISCONNECT) {
        await this.disconnectMetaAds(phone, session, event.profileName);
        return;
      }
    }

    switch (session.state) {
      case 'IDLE':
        await this.handleIdle(event, session);
        break;
      case 'BRAND_MENU':
        await this.handleBrandMenu(event, session);
        break;
      case 'BRAND_SETUP_NAME':
        await this.handleBrandName(event, session);
        break;
      case 'BRAND_SETUP_CATEGORY':
        await this.handleBrandCategory(event, session);
        break;
      case 'BRAND_SETUP_PHONE':
        await this.handleBrandPhone(event, session);
        break;
      case 'BRAND_SETUP_COLOR':
        await this.handleBrandColor(event, session);
        break;
      case 'BRAND_SETUP_LOGO':
        await this.handleBrandLogo(event, session);
        break;
      case 'AWAITING_PHOTOS':
        await this.handleAwaitingPhotos(event, session);
        break;
      case 'AWAITING_DETAILS':
        await this.handleAwaitingDetails(event, session);
        break;
      case 'AWAITING_CUSTOM_PROMPT_CHOICE':
        await this.handleCustomPromptChoice(event, session);
        break;
      case 'AWAITING_CUSTOM_PROMPT_TEXT':
        await this.handleCustomPromptText(event, session);
        break;
      case 'CHOOSE_POST_FORMAT':
        await this.handleChoosePostFormat(event, session);
        break;
      case 'CHOOSE_VIDEO_DURATION':
        await this.handleChooseVideoDuration(event, session);
        break;
      case 'CHOOSE_VIDEO_AUDIO':
        await this.handleChooseVideoAudio(event, session);
        break;
      case 'AD_CONNECT_CHOICE':
        await this.handleAdConnectChoice(event, session);
        break;
      case 'AD_CHOOSE_CITY':
        await this.handleAdChooseCity(event, session);
        break;
      case 'AD_CHOOSE_BUDGET':
        await this.handleAdChooseBudget(event, session);
        break;
      case 'AD_CONFIRM_LAUNCH':
        await this.handleAdConfirmLaunch(event, session);
        break;
    }
  }

  private async routeToMenuOrOnboarding(
    phone: string,
    session: UserSession,
    name?: string
  ): Promise<void> {
    const profile = await this.deps.profiles.get(phone);
    if (!profile) {
      await this.startOnboarding(phone, session, name);
      return;
    }
    await this.sendMainMenu(phone, name);
  }

  private async getCreditLine(phone: string): Promise<string> {
    if (!this.deps.guards) {
      return `🎟️ *Daily Credits:* ${config.DAILY_GENERATION_LIMIT} / ${config.DAILY_GENERATION_LIMIT} remaining today`;
    }
    const q = await this.deps.guards.getRemainingQuota(phone, config.DAILY_GENERATION_LIMIT);
    return `🎟️ *Daily Credits:* ${q.remaining} / ${q.limit} remaining today`;
  }

  private async startOnboarding(phone: string, session: UserSession, name?: string): Promise<void> {
    session.state = 'BRAND_SETUP_NAME';
    session.draftBrand = {};
    session.editingBrandField = undefined;
    await this.deps.sessions.set(session);

    const greeting = name ? `Welcome ${name}! ` : 'Welcome! ';
    const creditLine = await this.getCreditLine(phone);
    await whatsappClient.sendReplyButtons(
      phone,
      `${greeting}I’m *PromoBot* by NuskAI, your pocket AI creative studio.\n\n` +
        `Here’s what I do for your business:\n` +
        `• Turn raw phone photos into scroll-stopping social media posts\n` +
        `• Write ready-to-paste Instagram & WhatsApp captions\n` +
        `• Animate 1–5 photos into 5–15s promo videos with AI audio\n\n` +
        `${creditLine}\n` +
        `Quick commands anytime: */brand*, */post*, */video*, */help*, */menu*\n\n` +
        `Let’s set up your *Business Profile* first (takes 30 seconds) so every post matches your brand.\n\n` +
        `1️⃣ What is your *Business Name*? (e.g., _Apex Autos Lekki_)`,
      WELCOME_HELP_BUTTONS,
      undefined,
      config.WELCOME_IMAGE_URL
    );
  }

  private async sendMainMenu(phone: string, name?: string): Promise<void> {
    const greeting = name ? `Hi ${name}! ` : 'Hi! ';
    const creditLine = await this.getCreditLine(phone);
    await whatsappClient.sendReplyButtons(
      phone,
      `${greeting}Welcome back to *PromoBot*.\nWhat would you like to create today?\n\n` +
        `${creditLine}\n` +
        `Commands: */post* · */video* · */brand* · */help* · */reset*`,
      MAIN_MENU_BUTTONS,
      'Tap a button or type a /command',
      config.WELCOME_IMAGE_URL
    );
  }

  private async promptForPhotos(phone: string, mode: 'post' | 'video'): Promise<void> {
    const msg =
      mode === 'video'
        ? 'Send *1 to 5 photos* of the same item (e.g., front, interior, rear of your car or rooms of your apartment).'
        : 'Send *1 photo* for social posts (or up to *5 photos* of the same item if you also want a video).';
    await whatsappClient.sendText(phone, msg);
  }

  private async sendBrandMenu(phone: string, profile: BrandProfile): Promise<void> {
    const summary =
      `*Your Business Profile:*\n` +
      `• *Name:* ${profile.businessName}\n` +
      `• *Category:* ${profile.businessCategory}\n` +
      `• *Phone:* ${profile.displayPhone}\n` +
      `• *Color:* ${profile.accentColor ?? 'Auto (AI)'}\n` +
      `• *Logo:* ${profile.logoPath ? 'Uploaded ✅' : 'Not set'}`;

    await whatsappClient.sendListMessage(
      phone,
      summary,
      'Edit Profile',
      BRAND_EDIT_LIST_SECTIONS,
      'Brand Profile Settings'
    );
  }

  private async saveIncomingImage(mediaId: string, subdir = 'uploads'): Promise<string> {
    const { buffer, mimeType } = await whatsappClient.downloadMedia(mediaId);
    const ext = mimeType.includes('png') ? '.png' : mimeType.includes('webp') ? '.webp' : '.jpg';
    if (subdir === 'logos') {
      return mediaStorage.saveLogo(ext, buffer);
    }
    return mediaStorage.saveUpload(ext, buffer);
  }

  private async handleIdle(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    const profile = await this.deps.profiles.get(event.from);
    if (!profile) {
      if (event.kind === 'image') {
        const savedPath = await this.saveIncomingImage(event.mediaId);
        session.photos = [savedPath];
      }
      await this.startOnboarding(event.from, session, event.profileName);
      return;
    }

    if (event.kind === 'image') {
      const savedPath = await this.saveIncomingImage(event.mediaId);
      session.photos = [savedPath];
      await this.deps.sessions.set(session);
      await whatsappClient.sendReplyButtons(
        event.from,
        'Photo received! What would you like to turn it into?',
        MAIN_MENU_BUTTONS
      );
      return;
    }

    if (event.kind === 'button') {
      if (event.id === BOT_ACTIONS.POST || event.id === BOT_ACTIONS.VIDEO) {
        session.mode = event.id === BOT_ACTIONS.VIDEO ? 'video' : 'post';
        session.state = 'AWAITING_PHOTOS';
        await this.deps.sessions.set(session);

        if (session.photos.length > 0) {
          await whatsappClient.sendReplyButtons(
            event.from,
            `You have ${session.photos.length}/5 photo(s) ready. Send more of the same item or tap *Done, Next Step*.`,
            PHOTO_CONTROLS_BUTTONS
          );
        } else {
          await this.promptForPhotos(event.from, session.mode);
        }
        return;
      }

      if (event.id === BOT_ACTIONS.BRAND) {
        session.state = 'BRAND_MENU';
        await this.deps.sessions.set(session);
        await this.sendBrandMenu(event.from, profile);
        return;
      }
    }

    await this.sendMainMenu(event.from, event.profileName);
  }

  private async handleBrandMenu(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    const profile = await this.deps.profiles.get(event.from);
    if (!profile) {
      await this.startOnboarding(event.from, session, event.profileName);
      return;
    }

    if (event.kind !== 'list') {
      await this.sendBrandMenu(event.from, profile);
      return;
    }

    if (event.id === BOT_ACTIONS.MENU) {
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    if (event.id === BOT_ACTIONS.EDIT_NAME) {
      session.state = 'BRAND_SETUP_NAME';
      session.editingBrandField = 'name';
      await this.deps.sessions.set(session);
      await whatsappClient.sendText(event.from, 'Reply with your new *Business Name*:');
      return;
    }
    if (event.id === BOT_ACTIONS.EDIT_CATEGORY) {
      session.state = 'BRAND_SETUP_CATEGORY';
      session.editingBrandField = 'category';
      await this.deps.sessions.set(session);
      await whatsappClient.sendText(
        event.from,
        'Reply with what your business sells (e.g., _Luxury Cars_, _Real Estate_, _Interior Design_):'
      );
      return;
    }
    if (event.id === BOT_ACTIONS.EDIT_PHONE) {
      session.state = 'BRAND_SETUP_PHONE';
      session.editingBrandField = 'phone';
      await this.deps.sessions.set(session);
      await whatsappClient.sendText(event.from, 'Reply with your new *Display Phone Number*:');
      return;
    }
    if (event.id === BOT_ACTIONS.EDIT_COLOR) {
      session.state = 'BRAND_SETUP_COLOR';
      session.editingBrandField = 'color';
      await this.deps.sessions.set(session);
      await whatsappClient.sendListMessage(
        event.from,
        'Pick your *Brand Accent Color* from the list below:',
        'Choose Color',
        BRAND_COLOR_LIST_SECTIONS,
        'Brand Colors'
      );
      return;
    }
    if (event.id === BOT_ACTIONS.EDIT_LOGO) {
      session.state = 'BRAND_SETUP_LOGO';
      session.editingBrandField = 'logo';
      await this.deps.sessions.set(session);
      await whatsappClient.sendReplyButtons(
        event.from,
        'Send your *Brand Logo* image now:',
        BRAND_LOGO_BUTTONS
      );
      return;
    }

    await this.sendBrandMenu(event.from, profile);
  }

  private async handleBrandName(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    if (event.kind !== 'text' || event.text.length < 2) {
      await whatsappClient.sendText(event.from, 'Please reply with your *Business Name* (text).');
      return;
    }
    const name = event.text.slice(0, 60);

    if (session.editingBrandField === 'name') {
      const existing = await this.deps.profiles.get(event.from);
      if (existing) {
        await this.deps.profiles.set({ ...existing, businessName: name, updatedAt: Date.now() });
      }
      session.editingBrandField = undefined;
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    session.draftBrand = { ...session.draftBrand, businessName: name };
    session.state = 'BRAND_SETUP_CATEGORY';
    await this.deps.sessions.set(session);
    await whatsappClient.sendText(
      event.from,
      '2️⃣ What do you sell or offer? (e.g., _Car Dealership_, _Real Estate_, _Building Contractor_, _Fashion_)'
    );
  }

  private async handleBrandCategory(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    if (event.kind !== 'text' || event.text.length < 2) {
      await whatsappClient.sendText(
        event.from,
        'Please reply with what your business sells (e.g., _Car Dealership_, _Real Estate_).'
      );
      return;
    }
    const category = event.text.slice(0, 60);

    if (session.editingBrandField === 'category') {
      const existing = await this.deps.profiles.get(event.from);
      if (existing) {
        await this.deps.profiles.set({ ...existing, businessCategory: category, updatedAt: Date.now() });
      }
      session.editingBrandField = undefined;
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    session.draftBrand = { ...session.draftBrand, businessCategory: category };
    session.state = 'BRAND_SETUP_PHONE';
    await this.deps.sessions.set(session);
    await whatsappClient.sendText(
      event.from,
      '3️⃣ Reply with the *Phone Number* customers should call/WhatsApp (e.g., _+234 801 234 5678_).'
    );
  }

  private async handleBrandPhone(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    if (event.kind !== 'text' || event.text.length < 5) {
      await whatsappClient.sendText(event.from, 'Please reply with a valid *Phone Number*.');
      return;
    }
    const displayPhone = event.text.slice(0, 30);

    if (session.editingBrandField === 'phone') {
      const existing = await this.deps.profiles.get(event.from);
      if (existing) {
        await this.deps.profiles.set({ ...existing, displayPhone, updatedAt: Date.now() });
      }
      session.editingBrandField = undefined;
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    session.draftBrand = { ...session.draftBrand, displayPhone };
    session.state = 'BRAND_SETUP_COLOR';
    await this.deps.sessions.set(session);
    await whatsappClient.sendListMessage(
      event.from,
      '4️⃣ Optional: Pick your *Brand Accent Color* (or choose *Skip (Auto Colors)*):',
      'Choose Color',
      BRAND_COLOR_LIST_SECTIONS,
      'Brand Colors'
    );
  }

  private async handleBrandColor(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    let accentColor: string | undefined;
    let colorChosen = false;

    if ((event.kind === 'list' || event.kind === 'button') && event.id === BOT_ACTIONS.COLOR_SKIP) {
      accentColor = undefined;
      colorChosen = true;
    } else if ((event.kind === 'list' || event.kind === 'button') && BRAND_COLOR_MAP[event.id]) {
      accentColor = BRAND_COLOR_MAP[event.id];
      colorChosen = true;
    } else if (event.kind === 'text' && isHexColor(event.text)) {
      accentColor = event.text.trim().toUpperCase();
      colorChosen = true;
    }

    if (!colorChosen) {
      await whatsappClient.sendListMessage(
        event.from,
        'Please tap *Choose Color* below to pick a color or *Skip (Auto Colors)*:',
        'Choose Color',
        BRAND_COLOR_LIST_SECTIONS,
        'Brand Colors'
      );
      return;
    }

    if (session.editingBrandField === 'color') {
      const existing = await this.deps.profiles.get(event.from);
      if (existing) {
        await this.deps.profiles.set({ ...existing, accentColor, updatedAt: Date.now() });
      }
      session.editingBrandField = undefined;
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    session.draftBrand = { ...session.draftBrand, accentColor };
    session.state = 'BRAND_SETUP_LOGO';
    await this.deps.sessions.set(session);
    await whatsappClient.sendReplyButtons(
      event.from,
      '5️⃣ Optional: Send your *Brand Logo* image so I can place it on your posts, or tap *Skip Logo*.',
      BRAND_LOGO_BUTTONS
    );
  }

  private async handleBrandLogo(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    let logoPath: string | undefined;

    if (event.kind === 'image') {
      logoPath = await this.saveIncomingImage(event.mediaId, 'logos');
    } else if (event.kind === 'button' && event.id === BOT_ACTIONS.LOGO_SKIP) {
      logoPath = undefined;
    } else {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Please send a *Logo* image or tap *Skip Logo*.',
        BRAND_LOGO_BUTTONS
      );
      return;
    }

    if (session.editingBrandField === 'logo') {
      const existing = await this.deps.profiles.get(event.from);
      if (existing) {
        await this.deps.profiles.set({ ...existing, logoPath, updatedAt: Date.now() });
      }
      session.editingBrandField = undefined;
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    const profile: BrandProfile = {
      phone: event.from,
      businessName: session.draftBrand?.businessName ?? DEFAULT_BRAND_PROFILE.businessName,
      businessCategory: session.draftBrand?.businessCategory ?? DEFAULT_BRAND_PROFILE.businessCategory,
      displayPhone: session.draftBrand?.displayPhone ?? event.from,
      accentColor: session.draftBrand?.accentColor,
      logoPath,
      updatedAt: Date.now(),
    };
    await this.deps.profiles.set(profile);

    session.state = 'IDLE';
    session.draftBrand = undefined;
    await this.deps.sessions.set(session);

    await whatsappClient.sendReplyButtons(
      event.from,
      `You're all set! ✅\n• *Name:* ${profile.businessName}\n• *Category:* ${profile.businessCategory}\n• *Color:* ${profile.accentColor ?? 'Auto (AI)'}\n\nWhat would you like to create first?`,
      MAIN_MENU_BUTTONS
    );
  }

  private async handleAwaitingPhotos(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    if (event.kind === 'image') {
      if (session.photos.length >= 5) {
        await whatsappClient.sendReplyButtons(
          event.from,
          'Maximum of 5 photos reached. Tap *Done, Next Step* to continue or *Clear Photos* to restart.',
          PHOTO_CONTROLS_BUTTONS
        );
        return;
      }

      const savedPath = await this.saveIncomingImage(event.mediaId);
      session.photos.push(savedPath);
      await this.deps.sessions.set(session);

      await whatsappClient.sendReplyButtons(
        event.from,
        `Saved photo ${session.photos.length}/5. Send more angles of the same item or tap *Done, Next Step*.`,
        PHOTO_CONTROLS_BUTTONS
      );
      return;
    }

    if (event.kind === 'button') {
      if (event.id === BOT_ACTIONS.PHOTOS_CLEAR) {
        session.photos = [];
        await this.deps.sessions.set(session);
        await whatsappClient.sendText(event.from, 'Photos cleared. Please send your photo(s) now.');
        return;
      }

      if (event.id === BOT_ACTIONS.PHOTOS_DONE) {
        if (session.photos.length === 0) {
          await whatsappClient.sendText(event.from, 'Please send at least *1 photo* before continuing.');
          return;
        }
        session.state = 'AWAITING_DETAILS';
        await this.deps.sessions.set(session);
        await whatsappClient.sendText(
          event.from,
          'Now send a short text with the item details.\n\n_Example: "2019 Lexus RX 350, foreign used, 42M, Lekki"_'
        );
        return;
      }
    }

    await whatsappClient.sendReplyButtons(
      event.from,
      'Please send 1–5 photos, or tap *Done, Next Step*.',
      PHOTO_CONTROLS_BUTTONS
    );
  }

  private async handleAwaitingDetails(event: ParsedIncomingEvent, session: UserSession): Promise<void> {
    if (event.kind !== 'text' || event.text.length < 3) {
      await whatsappClient.sendText(
        event.from,
        'Please send a short *text* description (e.g., _"2019 Lexus RX 350, foreign used, 42M, Lekki"_).'
      );
      return;
    }

    const brand = await this.resolveBrand(event.from);
    const details = await openRouterService.extractItemDetails(event.text, {
      businessName: brand.businessName,
      businessCategory: brand.businessCategory,
      accentColor: brand.accentColor,
      hasLogo: Boolean(brand.logoPath),
    });

    session.rawDetails = event.text;
    session.customPrompt = undefined;
    session.extractedDetails = details;
    session.state = 'AWAITING_CUSTOM_PROMPT_CHOICE';
    await this.deps.sessions.set(session);

    await whatsappClient.sendReplyButtons(
      event.from,
      `Got it: *${details.headline}* (${details.price}).\n\nWant to add custom instructions (e.g. _"no price tag"_, _"sunset background"_, _"slow camera orbit"_) or continue with defaults?`,
      CUSTOM_PROMPT_CHOICE_BUTTONS
    );
  }

  private async handleCustomPromptChoice(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (event.kind === 'button' && event.id === BOT_ACTIONS.PROMPT_CUSTOM) {
      session.state = 'AWAITING_CUSTOM_PROMPT_TEXT';
      await this.deps.sessions.set(session);
      await whatsappClient.sendText(
        event.from,
        'Type your custom instructions (e.g., _"no price tag, keep natural background, add my logo top-right"_ or _"slow 360 camera orbit"_):'
      );
      return;
    }

    if (event.kind === 'button' && event.id === BOT_ACTIONS.PROMPT_DEFAULT) {
      session.state = 'CHOOSE_POST_FORMAT';
      await this.deps.sessions.set(session);
      await whatsappClient.sendReplyButtons(
        event.from,
        'Choose what to generate:',
        POST_FORMAT_BUTTONS
      );
      return;
    }

    await whatsappClient.sendReplyButtons(
      event.from,
      'Tap *Continue Default* or *Add Custom Prompt*:',
      CUSTOM_PROMPT_CHOICE_BUTTONS
    );
  }

  private async handleCustomPromptText(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (event.kind !== 'text' || event.text.length < 2 || !session.rawDetails) {
      await whatsappClient.sendText(event.from, 'Please type your custom instructions (text).');
      return;
    }

    const brand = await this.resolveBrand(event.from);
    session.customPrompt = event.text;
    session.extractedDetails = await openRouterService.extractItemDetails(
      session.rawDetails,
      {
        businessName: brand.businessName,
        businessCategory: brand.businessCategory,
        accentColor: brand.accentColor,
        hasLogo: Boolean(brand.logoPath),
      },
      event.text
    );

    session.state = 'CHOOSE_POST_FORMAT';
    await this.deps.sessions.set(session);

    await whatsappClient.sendReplyButtons(
      event.from,
      'Custom instructions applied! Choose what to generate:',
      POST_FORMAT_BUTTONS
    );
  }

  private async resolveBrand(phone: string) {
    const stored = await this.deps.profiles.get(phone);
    return {
      businessName: stored?.businessName ?? DEFAULT_BRAND_PROFILE.businessName,
      businessCategory: stored?.businessCategory ?? DEFAULT_BRAND_PROFILE.businessCategory,
      displayPhone: stored?.displayPhone || phone,
      accentColor: stored?.accentColor,
      logoPath: stored?.logoPath,
    };
  }

  private async checkAndConsumeQuota(
    phone: string,
    session: UserSession,
    cost: number
  ): Promise<{ allowed: boolean; remaining: number }> {
    if (!this.deps.guards) {
      return { allowed: true, remaining: config.DAILY_GENERATION_LIMIT };
    }
    const quota = await this.deps.guards.consumeDailyQuota(
      phone,
      config.DAILY_GENERATION_LIMIT,
      cost
    );
    if (!quota.allowed) {
      if (quota.remaining > 0) {
        session.state = 'CHOOSE_POST_FORMAT';
        await this.deps.sessions.set(session);
        await whatsappClient.sendReplyButtons(
          phone,
          `You have *${quota.remaining} credit${quota.remaining === 1 ? '' : 's'}* left today, which isn’t enough for this option (*${cost} credits*).\n\n` +
            `Pick *1 Quick Post* (1 credit) or wait until tomorrow when your ${config.DAILY_GENERATION_LIMIT} daily credits reset.`,
          POST_FORMAT_BUTTONS
        );
      } else {
        session.state = 'IDLE';
        await this.deps.sessions.set(session);
        await whatsappClient.sendText(
          phone,
          `You’ve used all *${config.DAILY_GENERATION_LIMIT} daily credits* for today. Your credits reset tomorrow! Type *menu* anytime.`
        );
      }
      return { allowed: false, remaining: quota.remaining };
    }
    return { allowed: true, remaining: quota.remaining };
  }

  private async handleChoosePostFormat(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (
      event.kind !== 'button' ||
      (event.id !== BOT_ACTIONS.POST_PACK_4 &&
        event.id !== BOT_ACTIONS.POST_PACK_1 &&
        event.id !== BOT_ACTIONS.POST_VIDEO_AI)
    ) {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Choose a format to generate:',
        POST_FORMAT_BUTTONS
      );
      return;
    }

    if (session.photos.length === 0 || !session.extractedDetails) {
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    if (event.id === BOT_ACTIONS.POST_VIDEO_AI) {
      session.state = 'CHOOSE_VIDEO_DURATION';
      await this.deps.sessions.set(session);
      await whatsappClient.sendReplyButtons(
        event.from,
        'How long should your AI Video be? (Max 15s)',
        VIDEO_DURATION_BUTTONS
      );
      return;
    }

    const creditCost = event.id === BOT_ACTIONS.POST_PACK_4 ? 4 : 1;
    const quota = await this.checkAndConsumeQuota(event.from, session, creditCost);
    if (!quota.allowed) return;

    const brand = await this.resolveBrand(event.from);
    const job: MediaJobPayload =
      event.id === BOT_ACTIONS.POST_PACK_4
        ? {
            type: 'social-pack',
            phone: event.from,
            photoPath: session.photos[0],
            styleIds: [...SOCIAL_STYLE_IDS],
            details: session.extractedDetails,
            remainingCredits: quota.remaining,
            brand,
          }
        : {
            type: 'social-pack',
            phone: event.from,
            photoPath: session.photos[0],
            styleIds: ['clean_showcase'],
            details: session.extractedDetails,
            remainingCredits: quota.remaining,
            brand,
          };

    const ackText =
      event.id === BOT_ACTIONS.POST_PACK_4
        ? `Got it! Generating 4 social media post options for you... (-4 credits, ${quota.remaining} left today)`
        : `Got it! Generating your social media post... (-1 credit, ${quota.remaining} left today)`;

    session.state = 'IDLE';
    await this.deps.sessions.set(session);

    await whatsappClient.sendText(event.from, ackText);
    await this.deps.queue.enqueue(job);
  }

  private async handleChooseVideoDuration(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    const durationMap: Record<string, 5 | 10 | 15> = {
      [BOT_ACTIONS.VID_DUR_5]: 5,
      [BOT_ACTIONS.VID_DUR_10]: 10,
      [BOT_ACTIONS.VID_DUR_15]: 15,
    };

    const duration = event.kind === 'button' ? durationMap[event.id] : undefined;
    if (!duration) {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Pick a video duration (5s, 10s, or 15s):',
        VIDEO_DURATION_BUTTONS
      );
      return;
    }

    session.videoDurationSeconds = duration;
    session.state = 'CHOOSE_VIDEO_AUDIO';
    await this.deps.sessions.set(session);

    await whatsappClient.sendReplyButtons(
      event.from,
      `Great (${duration}s)! Should the AI generate synchronized audio or keep it muted?`,
      VIDEO_AUDIO_BUTTONS
    );
  }

  private async handleChooseVideoAudio(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (
      event.kind !== 'button' ||
      (event.id !== BOT_ACTIONS.VID_AUDIO_AI && event.id !== BOT_ACTIONS.VID_AUDIO_NONE)
    ) {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Choose audio option for your AI Video:',
        VIDEO_AUDIO_BUTTONS
      );
      return;
    }

    if (session.photos.length === 0 || !session.extractedDetails) {
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.sendMainMenu(event.from, event.profileName);
      return;
    }

    const durationSeconds = session.videoDurationSeconds ?? 5;
    const videoCreditCost = durationSeconds === 15 ? 7 : durationSeconds === 10 ? 5 : 3;
    const quota = await this.checkAndConsumeQuota(event.from, session, videoCreditCost);
    if (!quota.allowed) return;

    const brand = await this.resolveBrand(event.from);
    const generateAudio = event.id === BOT_ACTIONS.VID_AUDIO_AI;

    const job: MediaJobPayload = {
      type: 'ai-video',
      phone: event.from,
      photoPaths: [...session.photos],
      durationSeconds,
      generateAudio,
      details: session.extractedDetails,
      remainingCredits: quota.remaining,
      brand,
    };

    session.state = 'IDLE';
    await this.deps.sessions.set(session);

    await whatsappClient.sendText(
      event.from,
      `Got it! Generating your ${durationSeconds}s AI Video (${generateAudio ? 'with AI audio' : 'no sound'})... (-${videoCreditCost} credits, ${quota.remaining} left today)`
    );
    await this.deps.queue.enqueue(job);
  }

  private async startPromoteFlow(
    phone: string,
    session: UserSession,
    profileName?: string
  ): Promise<void> {
    if (!session.lastGeneratedMedia) {
      await whatsappClient.sendText(
        phone,
        'Generate a post or video first, then tap *Promote FB & IG* right below it!'
      );
      await this.routeToMenuOrOnboarding(phone, session, profileName);
      return;
    }

    const conn = this.deps.metaAds ? await this.deps.metaAds.getConnection(phone) : null;
    if (!conn) {
      session.state = 'AD_CONNECT_CHOICE';
      await this.deps.sessions.set(session);

      if (this.deps.metaAds && metaAdsService.isConfigured()) {
        const oauthState = await this.deps.metaAds.createOAuthState(phone);
        const loginUrl = metaAdsService.buildLoginUrl(oauthState);
        await whatsappClient.sendCtaUrlButton(
          phone,
          `To run *Facebook & Instagram* ads directly from WhatsApp, connect your Meta Page & Ad Account in 1 step (takes ~60 seconds).\n\n` +
            `_Tip: Make sure your Meta Ad Account is set to Nigeria (NGN) for local prepaid bank transfers._`,
          'Connect Facebook & IG',
          loginUrl
        );
      }

      await whatsappClient.sendReplyButtons(
        phone,
        'No Meta Ad Account yet, or prefer us to set up and run the ad for you?',
        AD_CONNECT_FALLBACK_BUTTONS
      );
      return;
    }

    if (this.deps.metaAds && config.META_APP_ID && config.SHARE_BASE_URL) {
      const funding = await metaAdsService
        .checkAdAccountFunding(conn.adAccountId, conn.accessToken)
        .catch(() => ({ hasFundingSource: true }));

      if (!funding.hasFundingSource) {
        session.state = 'AD_CONNECT_CHOICE';
        await this.deps.sessions.set(session);

        const billingToken = await this.deps.metaAds.createBillingToken(phone);
        const billingUrl = `${config.SHARE_BASE_URL.replace(/\/+$/, '')}/ads/billing/${billingToken}`;
        await whatsappClient.sendCtaUrlButton(
          phone,
          `Your Ad Account (*${conn.adAccountName}*) needs a card or payment method before Meta can run ads.\n\nTap below to add one securely without opening Meta Ads Manager:`,
          'Add Payment Method',
          billingUrl
        );
        await whatsappClient.sendReplyButtons(
          phone,
          'Or if your card does not work on Meta, let our team handle it for you:',
          AD_CONNECT_FALLBACK_BUTTONS
        );
        return;
      }
    }

    session.state = 'AD_CHOOSE_CITY';
    session.adDraft = {};
    await this.deps.sessions.set(session);

    await whatsappClient.sendReplyButtons(
      phone,
      `Ready to promote *${session.lastGeneratedMedia.headline}* on *${conn.pageName}*!\n\n` +
        `Which city should we target? _(Tap a button or type any Nigerian city)_`,
      AD_CITY_BUTTONS
    );
  }

  private async handleAdConnectChoice(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (event.kind === 'button' && event.id === BOT_ACTIONS.AD_CONCIERGE) {
      const headline = session.lastGeneratedMedia?.headline ?? 'your listing';
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await whatsappClient.sendText(
        event.from,
        `✅ *Done-For-You Ad Setup Request Noted!*\n\n` +
          `For *${headline}*, our NuskAI team can set up and launch your Facebook & Instagram Click-to-WhatsApp campaign for you (Ad Budget + 15% service fee).\n\n` +
          `Automated Naira checkout via Flutterwave is coming next—for now, message NuskAI support with your budget & target city, or type *menu* to create another post.`
      );
      return;
    }

    await whatsappClient.sendReplyButtons(
      event.from,
      'Tap the *Connect Facebook & IG* link above once finished, or choose *Let Us Handle It* below:',
      AD_CONNECT_FALLBACK_BUTTONS
    );
  }

  private async handleAdChooseCity(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    let city: string | undefined;
    if (event.kind === 'button') {
      if (event.id === BOT_ACTIONS.AD_CITY_LAGOS) city = 'Lagos';
      else if (event.id === BOT_ACTIONS.AD_CITY_ABUJA) city = 'Abuja';
      else if (event.id === BOT_ACTIONS.AD_CITY_PH) city = 'Port Harcourt';
    } else if (event.kind === 'text' && event.text.trim().length >= 2) {
      city = event.text.trim().slice(0, 40);
    }

    if (!city) {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Pick a target city or type any city name (e.g., _Ibadan_, _Kano_):',
        AD_CITY_BUTTONS
      );
      return;
    }

    session.adDraft = { ...(session.adDraft ?? {}), city };
    session.state = 'AD_CHOOSE_BUDGET';
    await this.deps.sessions.set(session);

    await whatsappClient.sendReplyButtons(
      event.from,
      `Targeting *${city}*! Pick your daily ad budget (billed directly by Meta to your Ad Account):`,
      AD_BUDGET_BUTTONS
    );
  }

  private async handleAdChooseBudget(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (event.kind !== 'button') {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Choose your Meta ad budget & duration:',
        AD_BUDGET_BUTTONS
      );
      return;
    }

    let dailyBudgetNgn: number | undefined;
    let durationDays: number | undefined;
    if (event.id === BOT_ACTIONS.AD_BUDGET_5K) {
      dailyBudgetNgn = 5000;
      durationDays = 3;
    } else if (event.id === BOT_ACTIONS.AD_BUDGET_10K) {
      dailyBudgetNgn = 10000;
      durationDays = 5;
    }

    if (!dailyBudgetNgn || !durationDays) {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Choose your Meta ad budget & duration:',
        AD_BUDGET_BUTTONS
      );
      return;
    }

    session.adDraft = { ...(session.adDraft ?? {}), dailyBudgetNgn, durationDays };
    session.state = 'AD_CONFIRM_LAUNCH';
    await this.deps.sessions.set(session);

    const conn = this.deps.metaAds ? await this.deps.metaAds.getConnection(event.from) : null;
    const totalNgn = dailyBudgetNgn * durationDays;
    const city = session.adDraft.city ?? 'Nigeria';
    const placements = conn?.instagramActorId ? 'Facebook + Instagram' : 'Facebook';

    await whatsappClient.sendReplyButtons(
      event.from,
      `📣 *Ready to Launch Click-to-WhatsApp Ad*\n` +
        `• Item: *${session.lastGeneratedMedia?.headline ?? 'Your Post'}*\n` +
        `• Placements: *${placements}* (${conn?.pageName ?? 'Connected Page'})\n` +
        `• Location: *${city}*\n` +
        `• Budget: *₦${dailyBudgetNgn.toLocaleString()}/day × ${durationDays} days* (Total ~₦${totalNgn.toLocaleString()} billed by Meta)\n\n` +
        `Tap *Launch Ad Now* to publish!`,
      AD_CONFIRM_BUTTONS
    );
  }

  private async handleAdConfirmLaunch(
    event: ParsedIncomingEvent,
    session: UserSession
  ): Promise<void> {
    if (event.kind !== 'button' || event.id !== BOT_ACTIONS.AD_LAUNCH_NOW) {
      await whatsappClient.sendReplyButtons(
        event.from,
        'Tap *Launch Ad Now* to publish or *Cancel*:',
        AD_CONFIRM_BUTTONS
      );
      return;
    }

    const conn = this.deps.metaAds ? await this.deps.metaAds.getConnection(event.from) : null;
    const media = session.lastGeneratedMedia;
    const draft = session.adDraft;
    if (!conn || !media || !draft?.dailyBudgetNgn || !draft?.durationDays) {
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await this.routeToMenuOrOnboarding(event.from, session, event.profileName);
      return;
    }

    await whatsappClient.sendText(event.from, '🚀 Submitting your ad to Facebook & Instagram...');

    try {
      const brand = await this.resolveBrand(event.from);
      const result = await metaAdsService.launchClickToWhatsAppAd({
        connection: conn,
        headline: media.headline,
        caption: media.caption,
        mediaPath: media.filePath,
        mimeType: media.mimeType,
        whatsappPhoneNumber: brand.displayPhone || event.from,
        city: draft.city ?? 'Lagos',
        dailyBudgetNgn: draft.dailyBudgetNgn,
        durationDays: draft.durationDays,
      });

      session.state = 'IDLE';
      session.adDraft = undefined;
      await this.deps.sessions.set(session);

      await whatsappClient.sendReplyButtons(
        event.from,
        `✅ *Ad Submitted to Meta!*\n` +
          `• Status: *${result.status}*\n` +
          `• Ad ID: \`${result.adId}\`\n\n` +
          `Meta normally reviews ads within 15–60 minutes. Buyers will message you directly on WhatsApp!`,
        BACK_TO_MENU_BUTTONS
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Meta Ads API returned an error.';
      session.state = 'IDLE';
      await this.deps.sessions.set(session);
      await whatsappClient.sendReplyButtons(
        event.from,
        `⚠️ *Could not launch ad automatically:*\n${msg}\n\n` +
          `_Tip: Ensure your Facebook Page is linked to your WhatsApp number and your Meta Ad Account has funds._`,
        BACK_TO_MENU_BUTTONS
      );
    }
  }

  private async disconnectMetaAds(
    phone: string,
    session: UserSession,
    profileName?: string
  ): Promise<void> {
    if (this.deps.metaAds) {
      await this.deps.metaAds.deleteConnection(phone);
    }
    session.adDraft = undefined;
    session.state = 'IDLE';
    await this.deps.sessions.set(session);

    await whatsappClient.sendText(
      phone,
      '🔓 Your Meta Ad Account and Page have been unlinked from PromoBot.'
    );

    if (session.lastGeneratedMedia) {
      await this.startPromoteFlow(phone, session, profileName);
      return;
    }

    await this.routeToMenuOrOnboarding(phone, session, profileName);
  }
}
