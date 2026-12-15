import sharp from 'sharp';
import { config } from '../config.js';
import { mediaStorage } from '../store/mediaStorage.js';
import {
  ExtractedDetailsSchema,
  type ExtractedDetails,
  type SocialCreativeBrief,
} from '../types/media.js';

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';

const HEX_COLOR_NAMES: Record<string, string> = {
  '#D4AF37': 'warm metallic gold',
  '#2563EB': 'royal blue',
  '#DC2626': 'crimson red',
  '#059669': 'emerald green',
  '#111827': 'sleek jet black',
  '#EA580C': 'vibrant coral orange',
  '#7C3AED': 'royal purple',
  '#0D9488': 'modern teal',
  '#DB2777': 'stylish rose pink',
  '#1E3A8A': 'classic navy blue',
};

function describeColorName(hexOrName?: string): string | undefined {
  if (!hexOrName) return undefined;
  const upper = hexOrName.trim().toUpperCase();
  if (HEX_COLOR_NAMES[upper]) return HEX_COLOR_NAMES[upper];
  // Never pass raw #HEX strings into image/video prompts so models don't render them as text
  if (upper.startsWith('#')) return 'refined brand accent';
  return hexOrName;
}

const EXTRACTION_SYSTEM_PROMPT = `You are a creative director and copywriter for local businesses (car dealers, real estate agents, contractors, retail).
Extract structured listing details from the user's raw message, parse any custom visual/video preferences, write a subtle 9:16 camera motion plan, AND write 4 distinct, category-appropriate social media art-direction briefs.

CRITICAL ART-DIRECTION RULE:
- "creative_briefs[*].artDirection" must ONLY describe the background setting, lighting mood, and graphic typography layout—NEVER ask to change the subject's camera angle, perspective, or paint/material color.

Voiceover rule:
- "includeVoiceover" MUST be false by default.
- Set "includeVoiceover": true ONLY if the user explicitly asks for a voiceover, narration, or spoken audio in their instructions.
- If "includeVoiceover" is true and the user provided a script, copy it into "voiceoverScript". If they asked for a voiceover without writing a script, draft a punchy 1-sentence script (max 25 words) from the listing details.

Return ONLY valid JSON matching this exact schema:
{
  "category": "short category like automotive, real_estate, construction, or retail",
  "headline": "Short punchy title, max 48 chars",
  "price": "Formatted price with currency symbol or unit, e.g. ₦42M or $35,000",
  "specs": ["up to 4 short bullet specs, max 35 chars each"],
  "location": "City/neighborhood if mentioned, else empty string",
  "cta": "Short call to action, e.g. DM or Call to Inspect",
  "social_caption": "Engaging Instagram/WhatsApp caption with specs, phone/CTA, and 3-5 hashtags",
  "video_walkaround_prompt": "Natural handheld-stabilized 9:16 smartphone walkaround camera plan filmed on-site in the photo's real location (e.g., slow walk from the front three-quarter angle along the side profile, keeping natural daylight and real surroundings)",
  "visual_preferences": {
    "showPrice": true,
    "showPhone": true,
    "includeLogo": true,
    "logoPosition": "top-left | top-right | bottom-left | bottom-right | auto",
    "includeVoiceover": false,
    "voiceoverScript": "",
    "customImageDirective": "Any user visual request for images (e.g. 'sunset beach', 'keep natural background'), or empty string",
    "customVideoDirective": "Any user motion/mood request for video (e.g. 'slow 360 orbit'), or empty string"
  },
  "creative_briefs": [
    {
      "styleId": "clean_showcase",
      "aspectRatio": "1:1",
      "artDirection": "Crisp, clutter-free studio/architectural backdrop with softbox lighting tailored to this exact item category."
    },
    {
      "styleId": "editorial_luxury",
      "aspectRatio": "4:5",
      "artDirection": "Warm, magazine-cover editorial setting with refined typography and high-trust luxury mood."
    },
    {
      "styleId": "bold_social_ad",
      "aspectRatio": "1:1",
      "artDirection": "High-contrast, scroll-stopping Instagram/Facebook promo graphic with bold hierarchy."
    },
    {
      "styleId": "status_story",
      "aspectRatio": "9:16",
      "artDirection": "Full-bleed vertical WhatsApp Status / IG Story composition with clean top/bottom visual hierarchy."
    }
  ]
}`;

export class OpenRouterService {
  private get headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${config.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': config.OPENROUTER_APP_URL,
      'X-Title': config.OPENROUTER_APP_NAME,
    };
  }

  /**
   * Extracts structured item details, visual/audio preferences, walkaround plan, and 4 dynamic briefs.
   */
  async extractItemDetails(
    rawText: string,
    brand?: {
      businessName: string;
      businessCategory?: string;
      accentColor?: string;
      hasLogo?: boolean;
    },
    customPrompt?: string
  ): Promise<ExtractedDetails> {
    if (!config.OPENROUTER_API_KEY) {
      return this.fallbackExtract(rawText, brand?.businessName, customPrompt);
    }

    try {
      const contextLines = [
        brand?.businessName ? `Business Name: ${brand.businessName}` : '',
        brand?.businessCategory ? `Business Category: ${brand.businessCategory}` : '',
        brand?.hasLogo ? `Brand Logo: Uploaded and available` : '',
        `Listing details: ${rawText}`,
        customPrompt ? `User Custom Creative Instructions: ${customPrompt}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          model: config.OPENROUTER_LLM_MODEL,
          messages: [
            { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
            { role: 'user', content: contextLines },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'extracted_listing_details',
              strict: true,
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  category: { type: 'string' },
                  headline: { type: 'string' },
                  price: { type: 'string' },
                  specs: { type: 'array', items: { type: 'string' } },
                  location: { type: 'string' },
                  cta: { type: 'string' },
                  social_caption: { type: 'string' },
                  video_walkaround_prompt: { type: 'string' },
                  visual_preferences: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      showPrice: { type: 'boolean' },
                      showPhone: { type: 'boolean' },
                      includeLogo: { type: 'boolean' },
                      logoPosition: {
                        type: 'string',
                        enum: ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'auto'],
                      },
                      includeVoiceover: { type: 'boolean' },
                      voiceoverScript: { type: 'string' },
                      customImageDirective: { type: 'string' },
                      customVideoDirective: { type: 'string' },
                    },
                    required: [
                      'showPrice',
                      'showPhone',
                      'includeLogo',
                      'logoPosition',
                      'includeVoiceover',
                      'voiceoverScript',
                      'customImageDirective',
                      'customVideoDirective',
                    ],
                  },
                  creative_briefs: {
                    type: 'array',
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      properties: {
                        styleId: {
                          type: 'string',
                          enum: ['clean_showcase', 'editorial_luxury', 'bold_social_ad', 'status_story'],
                        },
                        aspectRatio: { type: 'string', enum: ['1:1', '4:5', '9:16'] },
                        artDirection: { type: 'string' },
                      },
                      required: ['styleId', 'aspectRatio', 'artDirection'],
                    },
                  },
                },
                required: [
                  'category',
                  'headline',
                  'price',
                  'specs',
                  'location',
                  'cta',
                  'social_caption',
                  'video_walkaround_prompt',
                  'visual_preferences',
                  'creative_briefs',
                ],
              },
            },
          },
          temperature: 0.3,
        }),
      });

      if (!res.ok) {
        console.warn(`OpenRouter LLM returned ${res.status}, using fallback parser`);
        return this.fallbackExtract(rawText, brand?.businessName, customPrompt);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        return this.fallbackExtract(rawText, brand?.businessName, customPrompt);
      }

      const cleaned = content.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = ExtractedDetailsSchema.safeParse(JSON.parse(cleaned));
      if (!parsed.success) {
        console.warn('OpenRouter JSON validation failed, using fallback:', parsed.error.flatten());
        return this.fallbackExtract(rawText, brand?.businessName, customPrompt);
      }

      return {
        ...parsed.data,
        specs: parsed.data.specs.slice(0, 4),
      };
    } catch (err) {
      console.warn('OpenRouter extractItemDetails error, using fallback:', err);
      return this.fallbackExtract(rawText, brand?.businessName, customPrompt);
    }
  }

  private fallbackExtract(
    rawText: string,
    businessName?: string,
    customPrompt?: string
  ): ExtractedDetails {
    const parts = rawText
      .split(/[,|\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const pricePart = parts.find((p) => /[$₦€£]|(\d+\s*[mk]\b)/i.test(p)) ?? 'Contact for Price';
    const headline = (parts[0] ?? rawText).slice(0, 48);
    const specs = parts.slice(1, 5).filter((p) => p !== pricePart).slice(0, 4);

    const combined = `${rawText} ${customPrompt ?? ''}`;
    const showPrice = !/\b(no price|without price|hide price|no price tag)\b/i.test(combined);
    const showPhone = !/\b(no phone|without phone|hide phone|no contact|hide number|no number)\b/i.test(
      combined
    );
    const includeLogo = !/\b(no logo|without logo|hide logo)\b/i.test(combined);

    let logoPosition: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'auto' = 'top-right';
    if (/top[- ]?left/i.test(combined)) logoPosition = 'top-left';
    else if (/bottom[- ]?left/i.test(combined)) logoPosition = 'bottom-left';
    else if (/bottom[- ]?right/i.test(combined)) logoPosition = 'bottom-right';
    else if (/top[- ]?right/i.test(combined)) logoPosition = 'top-right';

    const includeVoiceover = /\b(voiceover|voice over|narration|narrate|speak|script)\b/i.test(
      customPrompt ?? ''
    );
    let voiceoverScript = '';
    if (includeVoiceover && customPrompt) {
      const scriptMatch = customPrompt.match(/script\s*[:\-]\s*(.+)$/i);
      voiceoverScript = scriptMatch
        ? scriptMatch[1].trim().slice(0, 380)
        : `Check out this ${headline}${showPrice ? ` available now for ${pricePart}` : ''}${businessName ? ` at ${businessName}` : ''}.`;
    }

    return {
      category: 'general',
      headline,
      price: pricePart.slice(0, 40),
      specs,
      location: '',
      cta: 'DM or Call to Book Inspection',
      social_caption: `${headline}${showPrice ? ` — ${pricePart}` : ''}${businessName ? ` | ${businessName}` : ''}. Send us a DM today!`,
      video_walkaround_prompt:
        'Natural handheld-stabilized smartphone walkaround moving smoothly from the front three-quarter angle along the side details in the real-world setting.',
      visual_preferences: {
        showPrice,
        showPhone,
        includeLogo,
        logoPosition,
        includeVoiceover,
        voiceoverScript,
        customImageDirective: customPrompt?.slice(0, 280) ?? '',
        customVideoDirective: customPrompt?.slice(0, 280) ?? '',
      },
      creative_briefs: [
        {
          styleId: 'clean_showcase',
          aspectRatio: '1:1',
          artDirection: 'Clean architectural studio backdrop with softbox lighting and crisp modern typography.',
        },
        {
          styleId: 'editorial_luxury',
          aspectRatio: '4:5',
          artDirection: 'Warm golden-hour editorial setting with refined magazine-style layout.',
        },
        {
          styleId: 'bold_social_ad',
          aspectRatio: '1:1',
          artDirection: 'High-contrast, scroll-stopping social media promo graphic with bold hierarchy.',
        },
        {
          styleId: 'status_story',
          aspectRatio: '9:16',
          artDirection: 'Full-bleed vertical WhatsApp Status and IG Story layout with clean top and bottom hierarchy.',
        },
      ],
    };
  }

  /**
   * Generates a social-media-ready graphic using OpenRouter's /api/v1/images endpoint,
   * locking the exact subject from Reference Image 1 and placing any reduced-size logo cleanly in a corner.
   */
  async generateSocialGraphic(input: {
    photoPath: string;
    brief: SocialCreativeBrief;
    details: ExtractedDetails;
    brand: {
      businessName: string;
      displayPhone: string;
      accentColor?: string;
      logoPath?: string;
    };
  }): Promise<Buffer> {
    if (!config.OPENROUTER_API_KEY) {
      throw new Error('OPENROUTER_API_KEY is required for image generation');
    }

    const rawPhoto = await mediaStorage.readMedia(input.photoPath);
    const normalizedBuf = await sharp(rawPhoto)
      .rotate()
      .resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();

    const inputReferences: Array<{ type: 'image_url'; image_url: { url: string } }> = [
      {
        type: 'image_url',
        image_url: { url: `data:image/jpeg;base64,${normalizedBuf.toString('base64')}` },
      },
    ];

    let hasLogoRef = false;
    if (input.details.visual_preferences.includeLogo && input.brand.logoPath) {
      try {
        const rawLogo = await mediaStorage.readLogo(input.brand.logoPath);
        // Keep logo compact (max 160px) so it renders as a clean corner badge rather than dominating the layout
        const logoBuf = await sharp(rawLogo)
          .rotate()
          .resize({ width: 160, height: 160, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
        inputReferences.push({
          type: 'image_url',
          image_url: { url: `data:image/png;base64,${logoBuf.toString('base64')}` },
        });
        hasLogoRef = true;
      } catch {
        // Ignore missing logo file
      }
    }

    const prefs = input.details.visual_preferences;
    const logoCorner = prefs.logoPosition === 'auto' ? 'top-right' : prefs.logoPosition;
    const colorName = describeColorName(input.brand.accentColor);
    const accentInstruction = colorName
      ? `Use ${colorName} tones for subtle visual highlights or badge accents.`
      : `Choose a cohesive, high-contrast luxury color palette that complements the subject.`;

    const prompt = [
      `Create a polished, agency-grade social media marketing graphic for "${input.brand.businessName}".`,
      `STRICT SUBJECT & ANGLE LOCK (CRITICAL): Keep the EXACT subject from Reference Image 1 in its EXACT original camera angle, perspective, proportions, paint/material color, and physical details. NEVER rotate the subject, NEVER change the camera angle, NEVER recolor or repaint it, and NEVER swap or alter the car/building/product. Only enhance the background environment behind it, ground shadows, and graphic typography layout.`,
      hasLogoRef
        ? `LOGO PLACEMENT: Place Reference Image 2 as a SMALL, subtle corner brand logo badge (roughly 8–10% of image width) neatly anchored in the ${logoCorner} corner with comfortable margin, never oversized and never overlapping the main subject or headline. Reproduce the logo faithfully.`
        : '',
      `Art direction: ${input.brief.artDirection}`,
      accentInstruction,
      prefs.customImageDirective ? `User custom instructions: ${prefs.customImageDirective}` : '',
      `Typography & layout (clean safe margins, modern editorial hierarchy, zero gibberish):`,
      `- Headline: "${input.details.headline}"`,
      prefs.showPrice
        ? `- Price callout: "${input.details.price}"`
        : `- DO NOT include any price tag, price badge, or currency numbers anywhere on the image.`,
      prefs.showPhone && input.brand.displayPhone
        ? `- Contact phone: "${input.brand.displayPhone}"`
        : `- DO NOT include any phone number or contact number on the image.`,
      input.details.location ? `- Location tag: "${input.details.location}"` : '',
      `- Brand name: "${input.brand.businessName}"`,
      `CRITICAL TEXT RULE: NEVER render or write any hex color codes (such as #D4AF37 or #000000) or CSS color strings anywhere on the image. Keep text minimal, sharp, properly spelled, and well-spaced so the subject remains the hero.`,
    ]
      .filter(Boolean)
      .join('\n');

    const modelsToTry = [config.OPENROUTER_IMAGE_MODEL];
    if (
      config.OPENROUTER_IMAGE_FALLBACK_MODEL &&
      config.OPENROUTER_IMAGE_FALLBACK_MODEL !== config.OPENROUTER_IMAGE_MODEL
    ) {
      modelsToTry.push(config.OPENROUTER_IMAGE_FALLBACK_MODEL);
    }

    let lastErrorText = '';
    let lastStatus = 0;

    for (const model of modelsToTry) {
      const maxAttempts = model === config.OPENROUTER_IMAGE_MODEL ? 2 : 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const res = await fetch(`${OPENROUTER_BASE}/images`, {
          method: 'POST',
          headers: this.headers,
          body: JSON.stringify({
            model,
            prompt,
            aspect_ratio: input.brief.aspectRatio,
            resolution: '1K',
            response_format: 'b64_json',
            input_references: inputReferences,
          }),
        });

        if (res.ok) {
          const json = (await res.json()) as {
            data?: Array<{ b64_json?: string; url?: string }>;
          };
          const item = json.data?.[0];
          if (item?.b64_json) {
            return Buffer.from(item.b64_json, 'base64');
          }
          if (item?.url) {
            const imgRes = await fetch(item.url);
            if (!imgRes.ok) {
              throw new Error(`Failed to download generated image (${imgRes.status})`);
            }
            return Buffer.from(await imgRes.arrayBuffer());
          }
          throw new Error(`OpenRouter image generation returned no image data: ${JSON.stringify(json)}`);
        }

        lastStatus = res.status;
        lastErrorText = await res.text();
        const isTransient = [429, 500, 502, 503, 504].includes(res.status);
        if (!isTransient) {
          throw new Error(`OpenRouter image generation failed (${lastStatus}): ${lastErrorText}`);
        }
        console.warn(
          `[OpenRouter] Image model ${model} returned ${lastStatus} (attempt ${attempt}/${maxAttempts})`
        );
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempt * 1500));
        }
      }
    }

    throw new Error(`OpenRouter image generation failed (${lastStatus}): ${lastErrorText}`);
  }

  /**
   * Encodes the exact original reference image (EXIF-rotated, max 1536px) without altering
   * its aspect ratio, color, or adding artificial borders/blurs.
   */
  private async encodeReferenceImage(photoPath: string): Promise<string> {
    const rawPhoto = await mediaStorage.readMedia(photoPath);
    const outBuf = await sharp(rawPhoto)
      .rotate()
      .resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer();

    return `data:image/jpeg;base64,${outBuf.toString('base64')}`;
  }

  /**
   * Submits an async 9:16 vertical image-to-video job (1 to 5 images, 5–15s duration, native AI audio)
   * to OpenRouter (default: x-ai/grok-imagine-video-1.5-lite), polls every 15s until completed,
   * and downloads the resulting MP4 buffer.
   */
  async generateAiVideo(
    photoPaths: string[],
    prompt: string,
    options: {
      durationSeconds?: 5 | 10 | 15;
      generateAudio?: boolean;
      pollIntervalMs?: number;
      timeoutMs?: number;
    } = {}
  ): Promise<Buffer> {
    if (!config.OPENROUTER_API_KEY) {
      throw new Error('OPENROUTER_API_KEY is required for AI Video generation');
    }
    if (photoPaths.length === 0) {
      throw new Error('At least 1 photo is required for AI Video generation');
    }

    const duration = Math.min(options.durationSeconds ?? 5, config.MAX_VIDEO_DURATION_SECONDS);
    const generateAudio = options.generateAudio ?? true;
    const pollIntervalMs = options.pollIntervalMs ?? 15_000;
    const timeoutMs = options.timeoutMs ?? 6 * 60_000;

    const dataUris = await Promise.all(
      photoPaths.slice(0, 5).map((p) => this.encodeReferenceImage(p))
    );

    const basePayload: Record<string, unknown> = {
      model: config.OPENROUTER_VIDEO_MODEL,
      prompt,
      duration,
      resolution: '480p',
      aspect_ratio: '9:16',
      generate_audio: generateAudio,
    };

    if (dataUris.length === 1) {
      basePayload.frame_images = [
        {
          frame_type: 'first_frame',
          type: 'image_url',
          image_url: { url: dataUris[0] },
        },
      ];
    } else {
      basePayload.input_references = dataUris.map((url) => ({
        type: 'image_url',
        image_url: { url },
      }));
    }

    let submitRes = await fetch(`${OPENROUTER_BASE}/videos`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(basePayload),
    });

    if (!submitRes.ok && submitRes.status === 400 && basePayload.input_references) {
      console.warn('Video model rejected input_references; falling back to primary first_frame.');
      delete basePayload.input_references;
      basePayload.frame_images = [
        {
          frame_type: 'first_frame',
          type: 'image_url',
          image_url: { url: dataUris[0] },
        },
      ];
      submitRes = await fetch(`${OPENROUTER_BASE}/videos`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(basePayload),
      });
    }

    if (!submitRes.ok) {
      throw new Error(`OpenRouter video submit failed (${submitRes.status}): ${await submitRes.text()}`);
    }

    const submitData = (await submitRes.json()) as { id?: string; job_id?: string };
    const jobId = submitData.id ?? submitData.job_id;
    if (!jobId) {
      throw new Error(`OpenRouter video submit returned no job id: ${JSON.stringify(submitData)}`);
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));

      const statusRes = await fetch(`${OPENROUTER_BASE}/videos/${jobId}`, {
        headers: { Authorization: `Bearer ${config.OPENROUTER_API_KEY}` },
      });

      if (!statusRes.ok) {
        throw new Error(`OpenRouter video poll failed (${statusRes.status}): ${await statusRes.text()}`);
      }

      const statusData = (await statusRes.json()) as {
        status: 'pending' | 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'expired';
        error?: string;
      };

      if (statusData.status === 'completed') {
        const contentRes = await fetch(`${OPENROUTER_BASE}/videos/${jobId}/content`, {
          headers: { Authorization: `Bearer ${config.OPENROUTER_API_KEY}` },
        });
        if (!contentRes.ok) {
          throw new Error(`OpenRouter video download failed (${contentRes.status})`);
        }
        return Buffer.from(await contentRes.arrayBuffer());
      }

      if (
        statusData.status === 'failed' ||
        statusData.status === 'cancelled' ||
        statusData.status === 'expired'
      ) {
        throw new Error(
          `OpenRouter video job ${jobId} ended with status: ${statusData.status} (${statusData.error ?? 'unknown error'})`
        );
      }
    }

    throw new Error(`OpenRouter video job ${jobId} timed out after ${timeoutMs / 1000}s`);
  }
}

export const openRouterService = new OpenRouterService();
