import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import type { MetaAdConnection } from '../store/metaAdsStore.js';

interface MetaErrorResponse {
  error?: { message?: string; error_user_msg?: string; code?: number };
}

export interface DiscoveredMetaAssets {
  metaUserId?: string;
  adAccountId: string;
  adAccountName: string;
  adAccountCurrency: string;
  pageId: string;
  pageName: string;
  pageAccessToken?: string;
  instagramActorId?: string;
}

export interface LaunchAdInput {
  connection: MetaAdConnection;
  headline: string;
  caption: string;
  mediaPath: string;
  mimeType: 'image/png' | 'video/mp4';
  whatsappPhoneNumber: string;
  city: string;
  dailyBudgetNgn: number;
  durationDays: number;
}

export interface LaunchAdResult {
  campaignId: string;
  adSetId: string;
  adId: string;
  status: string;
}

const CITY_GEO_MAP: Record<string, { key: string; name: string; country: string }> = {
  lagos: { key: '1549940', name: 'Lagos', country: 'NG' },
  abuja: { key: '1545163', name: 'Abuja', country: 'NG' },
  'port harcourt': { key: '1551888', name: 'Port Harcourt', country: 'NG' },
};

export class MetaAdsService {
  private get graphBase(): string {
    return `https://graph.facebook.com/${config.WHATSAPP_API_VERSION}`;
  }

  isConfigured(): boolean {
    return Boolean(
      config.META_APP_ID &&
        config.EFFECTIVE_META_APP_SECRET &&
        config.META_LOGIN_CONFIG_ID &&
        config.EFFECTIVE_META_REDIRECT_URI
    );
  }

  buildLoginUrl(state: string): string {
    if (!config.META_APP_ID || !config.EFFECTIVE_META_REDIRECT_URI) {
      throw new Error('META_APP_ID and META_OAUTH_REDIRECT_URI / PUBLIC_BASE_URL must be configured');
    }

    const params = new URLSearchParams({
      client_id: config.META_APP_ID,
      redirect_uri: config.EFFECTIVE_META_REDIRECT_URI,
      config_id: config.META_LOGIN_CONFIG_ID,
      response_type: 'code',
      override_default_response_type: 'true',
      state,
    });

    return `https://www.facebook.com/${config.WHATSAPP_API_VERSION}/dialog/oauth?${params.toString()}`;
  }

  async exchangeCodeForToken(code: string): Promise<string> {
    if (
      !config.META_APP_ID ||
      !config.EFFECTIVE_META_APP_SECRET ||
      !config.EFFECTIVE_META_REDIRECT_URI
    ) {
      throw new Error('Meta OAuth credentials are not fully configured');
    }

    const params = new URLSearchParams({
      client_id: config.META_APP_ID,
      client_secret: config.EFFECTIVE_META_APP_SECRET,
      redirect_uri: config.EFFECTIVE_META_REDIRECT_URI,
      code,
    });

    const res = await fetch(`${this.graphBase}/oauth/access_token?${params.toString()}`);
    const data = (await res.json()) as { access_token?: string } & MetaErrorResponse;
    if (!res.ok || !data.access_token) {
      throw new Error(
        data.error?.error_user_msg ??
          data.error?.message ??
          `Meta token exchange failed (${res.status})`
      );
    }

    return data.access_token;
  }

  async fetchUserAssets(accessToken: string): Promise<DiscoveredMetaAssets> {
    const authHeader = { Authorization: `Bearer ${accessToken}` };

    const [meRes, adAccRes, pagesRes] = await Promise.all([
      fetch(`${this.graphBase}/me?fields=id,name`, { headers: authHeader }),
      fetch(
        `${this.graphBase}/me/adaccounts?fields=id,name,currency,account_status&limit=25`,
        { headers: authHeader }
      ),
      fetch(
        `${this.graphBase}/me/accounts?fields=id,name,access_token,instagram_business_account&limit=25`,
        { headers: authHeader }
      ),
    ]);

    const meData = (await meRes.json()) as { id?: string } & MetaErrorResponse;
    const adAccData = (await adAccRes.json()) as {
      data?: Array<{ id: string; name?: string; currency?: string; account_status?: number }>;
    } & MetaErrorResponse;
    const pagesData = (await pagesRes.json()) as {
      data?: Array<{
        id: string;
        name?: string;
        access_token?: string;
        instagram_business_account?: { id: string };
      }>;
    } & MetaErrorResponse;

    const adAccounts = adAccData.data ?? [];
    const activeAdAccount = adAccounts.find((a) => a.account_status === 1) ?? adAccounts[0];
    if (!activeAdAccount) {
      throw new Error(
        'No Meta Ad Account was shared or found. Please select at least one Ad Account during Facebook Login.'
      );
    }

    const pages = pagesData.data ?? [];
    const primaryPage = pages[0];
    if (!primaryPage) {
      throw new Error(
        'No Facebook Page was shared or found. Please select at least one Facebook Page during Facebook Login.'
      );
    }

    return {
      metaUserId: meData.id,
      adAccountId: activeAdAccount.id,
      adAccountName: activeAdAccount.name ?? activeAdAccount.id,
      adAccountCurrency: activeAdAccount.currency ?? 'NGN',
      pageId: primaryPage.id,
      pageName: primaryPage.name ?? primaryPage.id,
      pageAccessToken: primaryPage.access_token,
      instagramActorId: primaryPage.instagram_business_account?.id,
    };
  }

  async checkAdAccountFunding(
    adAccountId: string,
    accessToken: string
  ): Promise<{ hasFundingSource: boolean; displayString?: string }> {
    const actId = adAccountId.startsWith('act_') ? adAccountId : `act_${adAccountId}`;
    const res = await fetch(
      `${this.graphBase}/${actId}?fields=funding_source,funding_source_details`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) {
      throw new Error(`Unable to check ad account billing status (${res.status})`);
    }
    const data = (await res.json()) as {
      funding_source?: string;
      funding_source_details?: { id?: string; display_string?: string };
    };
    return {
      hasFundingSource: Boolean(data.funding_source || data.funding_source_details?.id),
      displayString: data.funding_source_details?.display_string,
    };
  }

  private async postForm(
    url: string,
    accessToken: string,
    body: Record<string, string>
  ): Promise<Record<string, unknown>> {
    const form = new URLSearchParams({ ...body, access_token: accessToken });
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = (await res.json()) as Record<string, unknown> & MetaErrorResponse;
    if (!res.ok || data.error) {
      throw new Error(
        data.error?.error_user_msg ?? data.error?.message ?? `Meta Graph API error (${res.status})`
      );
    }
    return data;
  }

  private async uploadAdImage(
    actId: string,
    accessToken: string,
    filePath: string
  ): Promise<string> {
    const bytes = await fs.readFile(filePath);
    const form = new FormData();
    form.append('access_token', accessToken);
    form.append('filename', new Blob([bytes], { type: 'image/png' }), path.basename(filePath));

    const res = await fetch(`${this.graphBase}/${actId}/adimages`, {
      method: 'POST',
      body: form,
    });
    const data = (await res.json()) as {
      images?: Record<string, { hash?: string }>;
    } & MetaErrorResponse;

    const firstImage = data.images ? Object.values(data.images)[0] : undefined;
    if (!res.ok || !firstImage?.hash) {
      throw new Error(
        data.error?.error_user_msg ??
          data.error?.message ??
          `Meta Ad Image upload failed (${res.status})`
      );
    }
    return firstImage.hash;
  }

  private async uploadAdVideo(
    actId: string,
    accessToken: string,
    filePath: string
  ): Promise<string> {
    const bytes = await fs.readFile(filePath);
    const form = new FormData();
    form.append('access_token', accessToken);
    form.append('source', new Blob([bytes], { type: 'video/mp4' }), path.basename(filePath));

    const res = await fetch(`${this.graphBase}/${actId}/advideos`, {
      method: 'POST',
      body: form,
    });
    const data = (await res.json()) as { id?: string } & MetaErrorResponse;
    if (!res.ok || !data.id) {
      throw new Error(
        data.error?.error_user_msg ??
          data.error?.message ??
          `Meta Ad Video upload failed (${res.status})`
      );
    }
    return data.id;
  }

  async launchClickToWhatsAppAd(input: LaunchAdInput): Promise<LaunchAdResult> {
    const { connection } = input;
    const actId = connection.adAccountId.startsWith('act_')
      ? connection.adAccountId
      : `act_${connection.adAccountId}`;

    // 1. Create Campaign (Click-to-WhatsApp Engagement)
    const campaign = await this.postForm(`${this.graphBase}/${actId}/campaigns`, connection.accessToken, {
      name: `PromoBot: ${input.headline.slice(0, 60)}`,
      objective: 'OUTCOME_ENGAGEMENT',
      status: 'ACTIVE',
      special_ad_categories: JSON.stringify(['NONE']),
    });
    const campaignId = String(campaign.id);

    // 2. Build targeting & budget (minor units: kobo/cents; fallback to ~$5/day if non-NGN)
    const dailyMinor =
      connection.adAccountCurrency.toUpperCase() === 'NGN'
        ? Math.max(150_000, Math.round(input.dailyBudgetNgn * 100))
        : Math.max(500, Math.round((input.dailyBudgetNgn / 1500) * 100));

    const normalizedCity = input.city.trim().toLowerCase();
    const matchedCity = CITY_GEO_MAP[normalizedCity];
    const geoLocations = matchedCity
      ? {
          cities: [{ key: matchedCity.key, radius: 25, distance_unit: 'kilometer' }],
        }
      : { countries: ['NG'] };

    const endTimeUnix = Math.floor(Date.now() / 1000) + input.durationDays * 24 * 3600;

    const adSet = await this.postForm(`${this.graphBase}/${actId}/adsets`, connection.accessToken, {
      name: `${input.headline.slice(0, 40)} - ${input.city}`,
      campaign_id: campaignId,
      daily_budget: String(dailyMinor),
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'CONVERSATIONS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      destination_type: 'WHATSAPP',
      promoted_object: JSON.stringify({
        page_id: connection.pageId,
        whatsapp_phone_number: input.whatsappPhoneNumber,
      }),
      targeting: JSON.stringify({
        geo_locations: geoLocations,
        age_min: 20,
        age_max: 60,
        publisher_platforms: connection.instagramActorId ? ['facebook', 'instagram'] : ['facebook'],
      }),
      end_time: String(endTimeUnix),
      status: 'ACTIVE',
    });
    const adSetId = String(adSet.id);

    // 3. Upload media & create AdCreative
    const objectStorySpec: Record<string, unknown> = {
      page_id: connection.pageId,
      ...(connection.instagramActorId ? { instagram_actor_id: connection.instagramActorId } : {}),
    };

    if (input.mimeType === 'video/mp4') {
      const videoId = await this.uploadAdVideo(actId, connection.accessToken, input.mediaPath);
      objectStorySpec.video_data = {
        video_id: videoId,
        message: input.caption.slice(0, 900),
        title: input.headline.slice(0, 100),
        call_to_action: {
          type: 'WHATSAPP_MESSAGE',
          value: { app_destination: 'WHATSAPP' },
        },
      };
    } else {
      const imageHash = await this.uploadAdImage(actId, connection.accessToken, input.mediaPath);
      objectStorySpec.link_data = {
        image_hash: imageHash,
        link: `https://wa.me/${input.whatsappPhoneNumber.replace(/[^\d]/g, '')}`,
        message: input.caption.slice(0, 900),
        name: input.headline.slice(0, 100),
        call_to_action: {
          type: 'WHATSAPP_MESSAGE',
          value: { app_destination: 'WHATSAPP' },
        },
      };
    }

    const creative = await this.postForm(
      `${this.graphBase}/${actId}/adcreatives`,
      connection.accessToken,
      {
        name: `Creative: ${input.headline.slice(0, 50)}`,
        object_story_spec: JSON.stringify(objectStorySpec),
      }
    );
    const creativeId = String(creative.id);

    // 4. Create Ad
    const ad = await this.postForm(`${this.graphBase}/${actId}/ads`, connection.accessToken, {
      name: `Ad: ${input.headline.slice(0, 50)}`,
      adset_id: adSetId,
      creative: JSON.stringify({ creative_id: creativeId }),
      status: 'ACTIVE',
    });

    return {
      campaignId,
      adSetId,
      adId: String(ad.id),
      status: 'IN_REVIEW / ACTIVE',
    };
  }

  /** Parses and HMAC-verifies Meta's signed_request used by Deauthorize and Data Deletion callbacks. */
  parseSignedRequest(signedRequest: string): { user_id?: string } | null {
    const secret = config.EFFECTIVE_META_APP_SECRET;
    if (!secret) return null;
    const parts = signedRequest.split('.');
    if (parts.length !== 2) return null;

    const [encodedSig, payload] = parts;
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const actualBuf = Buffer.from(encodedSig);
    const expectedBuf = Buffer.from(expectedSig);
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }

    try {
      const json = Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
        'utf8'
      );
      return JSON.parse(json) as { user_id?: string };
    } catch {
      return null;
    }
  }
}

export const metaAdsService = new MetaAdsService();
