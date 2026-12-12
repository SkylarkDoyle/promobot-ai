import type { ExtractedDetails } from './media.js';

export type ConversationState =
  | 'IDLE'
  | 'BRAND_MENU'
  | 'BRAND_SETUP_NAME'
  | 'BRAND_SETUP_CATEGORY'
  | 'BRAND_SETUP_PHONE'
  | 'BRAND_SETUP_COLOR'
  | 'BRAND_SETUP_LOGO'
  | 'AWAITING_PHOTOS'
  | 'AWAITING_DETAILS'
  | 'AWAITING_CUSTOM_PROMPT_CHOICE'
  | 'AWAITING_CUSTOM_PROMPT_TEXT'
  | 'CHOOSE_POST_FORMAT'
  | 'CHOOSE_VIDEO_DURATION'
  | 'CHOOSE_VIDEO_AUDIO'
  | 'CHOOSE_VIDEO_BRANDING';

export type StudioMode = 'post' | 'video';

export interface BrandProfile {
  phone: string;
  businessName: string;
  businessCategory: string;
  displayPhone: string;
  accentColor?: string;
  logoPath?: string;
  updatedAt: number;
}

export interface UserSession {
  phone: string;
  state: ConversationState;
  mode?: StudioMode;
  photos: string[]; // 1 to 5 local file paths
  rawDetails?: string;
  customPrompt?: string;
  extractedDetails?: ExtractedDetails;
  videoDurationSeconds?: 5 | 10 | 15;
  videoGenerateAudio?: boolean;
  /** Used during BRAND_SETUP multi-step or single-field edit flow */
  draftBrand?: Partial<BrandProfile>;
  editingBrandField?: 'name' | 'category' | 'phone' | 'color' | 'logo';
  updatedAt: number;
}
