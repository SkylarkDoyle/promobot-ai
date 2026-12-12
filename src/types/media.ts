import { z } from 'zod';

export const SOCIAL_STYLE_IDS = [
  'clean_showcase',
  'editorial_luxury',
  'bold_social_ad',
  'status_story',
] as const;

export type SocialStyleId = (typeof SOCIAL_STYLE_IDS)[number];

export const SocialCreativeBriefSchema = z.object({
  styleId: z.enum(SOCIAL_STYLE_IDS),
  aspectRatio: z.enum(['1:1', '4:5', '9:16']),
  artDirection: z.string().min(10).max(400),
});

export type SocialCreativeBrief = z.infer<typeof SocialCreativeBriefSchema>;

export const VisualPreferencesSchema = z.object({
  showPrice: z.boolean().default(true),
  showPhone: z.boolean().default(true),
  includeLogo: z.boolean().default(true),
  logoPosition: z
    .enum(['top-left', 'top-right', 'bottom-left', 'bottom-right', 'auto'])
    .default('top-right'),
  includeVoiceover: z.boolean().default(false),
  voiceoverScript: z.string().max(400).default(''),
  customImageDirective: z.string().max(300).default(''),
  customVideoDirective: z.string().max(300).default(''),
});

export type VisualPreferences = z.infer<typeof VisualPreferencesSchema>;

export const ExtractedDetailsSchema = z.object({
  category: z.string().min(1).max(40).default('general'),
  headline: z.string().min(1).max(120),
  price: z.string().min(1).max(40),
  specs: z.array(z.string().min(1).max(60)).max(6).default([]),
  location: z.string().max(60).default(''),
  cta: z.string().max(60).default('DM or Call Now'),
  social_caption: z.string().min(1).max(1000),
  video_walkaround_prompt: z.string().max(500).default(''),
  visual_preferences: VisualPreferencesSchema.default({
    showPrice: true,
    showPhone: true,
    includeLogo: true,
    logoPosition: 'top-right',
    includeVoiceover: false,
    voiceoverScript: '',
    customImageDirective: '',
    customVideoDirective: '',
  }),
  creative_briefs: z.array(SocialCreativeBriefSchema).length(4),
});

export type ExtractedDetails = z.infer<typeof ExtractedDetailsSchema>;

export interface SocialPackJobPayload {
  type: 'social-pack';
  phone: string;
  photoPath: string;
  styleIds: SocialStyleId[];
  details: ExtractedDetails;
  brand: {
    businessName: string;
    businessCategory: string;
    displayPhone: string;
    accentColor?: string;
    logoPath?: string;
  };
}

export type VideoBrandingStyle = 'strip' | 'endcard' | 'none';

export interface AiVideoJobPayload {
  type: 'ai-video';
  phone: string;
  photoPaths: string[]; // 1 to 5 images of the same subject
  durationSeconds: 5 | 10 | 15;
  generateAudio: boolean;
  brandingStyle: VideoBrandingStyle;
  details: ExtractedDetails;
  brand: {
    businessName: string;
    businessCategory: string;
    displayPhone: string;
    accentColor?: string;
    logoPath?: string;
  };
}

export type MediaJobPayload = SocialPackJobPayload | AiVideoJobPayload;
