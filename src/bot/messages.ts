import type { ListSection, ReplyButtonOption } from '../types/whatsapp.js';

export const BOT_ACTIONS = {
  POST: 'action_post',
  VIDEO: 'action_video',
  BRAND: 'action_brand',
  HELP: 'action_help',
  MENU: 'action_menu',
  CANCEL: 'action_cancel',
  PHOTOS_DONE: 'photos_done',
  PHOTOS_CLEAR: 'photos_clear',
  COLOR_SKIP: 'brand_color_skip',
  COLOR_GOLD: 'brand_color_gold',
  COLOR_BLUE: 'brand_color_blue',
  COLOR_RED: 'brand_color_red',
  COLOR_GREEN: 'brand_color_green',
  COLOR_BLACK: 'brand_color_black',
  COLOR_ORANGE: 'brand_color_orange',
  COLOR_PURPLE: 'brand_color_purple',
  COLOR_TEAL: 'brand_color_teal',
  COLOR_PINK: 'brand_color_pink',
  COLOR_NAVY: 'brand_color_navy',
  LOGO_SKIP: 'brand_logo_skip',
  PROMPT_DEFAULT: 'prompt_default',
  PROMPT_CUSTOM: 'prompt_custom',
  POST_PACK_4: 'post_pack_4',
  POST_PACK_1: 'post_pack_1',
  POST_VIDEO_AI: 'post_video_ai',
  VID_DUR_5: 'vid_dur_5',
  VID_DUR_10: 'vid_dur_10',
  VID_DUR_15: 'vid_dur_15',
  VID_AUDIO_AI: 'vid_audio_ai',
  VID_AUDIO_NONE: 'vid_audio_none',
  VID_BRAND_STRIP: 'vid_brand_strip',
  VID_BRAND_ENDCARD: 'vid_brand_endcard',
  VID_BRAND_NONE: 'vid_brand_none',
  RETRY_POST: 'retry_post',
  EDIT_NAME: 'brand_edit_name',
  EDIT_CATEGORY: 'brand_edit_category',
  EDIT_PHONE: 'brand_edit_phone',
  EDIT_COLOR: 'brand_edit_color',
  EDIT_LOGO: 'brand_edit_logo',
} as const;

export const MAIN_MENU_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.POST, title: 'Create Social Post' },
  { id: BOT_ACTIONS.VIDEO, title: 'Create AI Video' },
  { id: BOT_ACTIONS.BRAND, title: 'Brand Profile' },
];

export const BACK_TO_MENU_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.MENU, title: 'Main Menu' },
];

export const WELCOME_HELP_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.HELP, title: 'Help & Commands' },
];

export const BRAND_COLOR_LIST_SECTIONS: ListSection[] = [
  {
    title: 'Optional / Auto',
    rows: [
      { id: BOT_ACTIONS.COLOR_SKIP, title: 'Skip (Auto Colors)', description: 'Let AI choose the best colors per post' },
    ],
  },
  {
    title: 'Primary Colors',
    rows: [
      { id: BOT_ACTIONS.COLOR_GOLD, title: 'Gold', description: 'Luxury & premium gold' },
      { id: BOT_ACTIONS.COLOR_BLUE, title: 'Royal Blue', description: 'Trustworthy & bold blue' },
      { id: BOT_ACTIONS.COLOR_RED, title: 'Crimson Red', description: 'High-energy promo red' },
      { id: BOT_ACTIONS.COLOR_GREEN, title: 'Emerald Green', description: 'Fresh & modern green' },
      { id: BOT_ACTIONS.COLOR_BLACK, title: 'Jet Black', description: 'Sleek monochrome black' },
    ],
  },
  {
    title: 'Secondary Colors',
    rows: [
      { id: BOT_ACTIONS.COLOR_ORANGE, title: 'Coral Orange', description: 'Warm & vibrant orange' },
      { id: BOT_ACTIONS.COLOR_PURPLE, title: 'Royal Purple', description: 'Creative & upscale purple' },
      { id: BOT_ACTIONS.COLOR_TEAL, title: 'Teal', description: 'Clean & modern teal' },
      { id: BOT_ACTIONS.COLOR_NAVY, title: 'Navy Blue', description: 'Classic executive navy' },
    ],
  },
];

export const BRAND_COLOR_MAP: Record<string, string> = {
  [BOT_ACTIONS.COLOR_GOLD]: '#D4AF37',
  [BOT_ACTIONS.COLOR_BLUE]: '#2563EB',
  [BOT_ACTIONS.COLOR_RED]: '#DC2626',
  [BOT_ACTIONS.COLOR_GREEN]: '#059669',
  [BOT_ACTIONS.COLOR_BLACK]: '#111827',
  [BOT_ACTIONS.COLOR_ORANGE]: '#EA580C',
  [BOT_ACTIONS.COLOR_PURPLE]: '#7C3AED',
  [BOT_ACTIONS.COLOR_TEAL]: '#0D9488',
  [BOT_ACTIONS.COLOR_PINK]: '#DB2777',
  [BOT_ACTIONS.COLOR_NAVY]: '#1E3A8A',
};

export const BRAND_LOGO_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.LOGO_SKIP, title: 'Skip Logo' },
  { id: BOT_ACTIONS.MENU, title: 'Main Menu' },
];

export const BRAND_EDIT_LIST_SECTIONS: ListSection[] = [
  {
    title: 'Update Brand Profile',
    rows: [
      { id: BOT_ACTIONS.EDIT_NAME, title: 'Edit Business Name', description: 'Change your displayed business name' },
      { id: BOT_ACTIONS.EDIT_CATEGORY, title: 'Edit Category', description: 'What you sell (e.g. Cars, Real Estate)' },
      { id: BOT_ACTIONS.EDIT_PHONE, title: 'Edit Phone Number', description: 'Update your contact number' },
      { id: BOT_ACTIONS.EDIT_COLOR, title: 'Edit Brand Color', description: 'Pick from primary & secondary colors' },
      { id: BOT_ACTIONS.EDIT_LOGO, title: 'Upload / Change Logo', description: 'Send a logo image for your posts' },
      { id: BOT_ACTIONS.MENU, title: 'Back to Main Menu', description: 'Return to main menu' },
    ],
  },
];

export const PHOTO_CONTROLS_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.PHOTOS_DONE, title: 'Done, Next Step' },
  { id: BOT_ACTIONS.PHOTOS_CLEAR, title: 'Clear Photos' },
  { id: BOT_ACTIONS.MENU, title: 'Main Menu' },
];

export const CUSTOM_PROMPT_CHOICE_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.PROMPT_DEFAULT, title: 'Continue Default' },
  { id: BOT_ACTIONS.PROMPT_CUSTOM, title: 'Add Custom Prompt' },
  { id: BOT_ACTIONS.MENU, title: 'Main Menu' },
];

export const POST_FORMAT_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.POST_PACK_4, title: '4 Social Posts' },
  { id: BOT_ACTIONS.POST_PACK_1, title: '1 Quick Post' },
  { id: BOT_ACTIONS.POST_VIDEO_AI, title: 'AI Video' },
];

export const VIDEO_DURATION_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.VID_DUR_5, title: '5s Clip' },
  { id: BOT_ACTIONS.VID_DUR_10, title: '10s Clip' },
  { id: BOT_ACTIONS.VID_DUR_15, title: '15s Clip' },
];

export const VIDEO_AUDIO_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.VID_AUDIO_AI, title: 'AI Audio' },
  { id: BOT_ACTIONS.VID_AUDIO_NONE, title: 'No Sound' },
  { id: BOT_ACTIONS.MENU, title: 'Main Menu' },
];

export const VIDEO_BRANDING_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.VID_BRAND_STRIP, title: 'Bottom Strip' },
  { id: BOT_ACTIONS.VID_BRAND_ENDCARD, title: '2s End-Card' },
  { id: BOT_ACTIONS.VID_BRAND_NONE, title: 'Clean (No Bar)' },
];

export const DELIVERY_FOLLOWUP_BUTTONS: ReplyButtonOption[] = [
  { id: BOT_ACTIONS.RETRY_POST, title: 'Regenerate' },
  { id: BOT_ACTIONS.MENU, title: 'New Post' },
];

export const HELP_TEXT =
  `*How PromoBot by NuskAI Works:*\n` +
  `1. Send *1–5 clear photos* of your item (e.g., car exterior/interior, house rooms, or product angles).\n` +
  `2. Share a short description (model, price, location).\n` +
  `3. Optionally add a custom prompt (e.g., _"no price tag"_, _"sunset background"_).\n` +
  `4. Pick *4 Social Posts*, *1 Quick Post*, or an *AI Video (5–15s)*.\n\n` +
  `*Quick Commands:*\n` +
  `• \`/menu\` — Open main menu\n` +
  `• \`/post\` — Create social graphics\n` +
  `• \`/video\` — Create AI promo video\n` +
  `• \`/brand\` — Update business profile\n` +
  `• \`/reset\` — Cancel & start over`;
