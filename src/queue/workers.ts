import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DELIVERY_FOLLOWUP_BUTTONS } from '../bot/messages.js';
import { config } from '../config.js';
import { openRouterService } from '../services/openrouter.js';
import { applyVideoBranding } from '../services/videoBranding.js';
import { whatsappClient } from '../services/whatsapp.js';
import { mediaStorage } from '../store/mediaStorage.js';
import type { MediaJobPayload } from '../types/media.js';
import { createShareEntry } from '../webhook/shareRoutes.js';

function formatShareUrl(shareId: string): string | null {
  if (!config.SHARE_BASE_URL) return null;
  const base = config.SHARE_BASE_URL.replace(/\/+$/, '');
  return `${base}/share/${shareId}`;
}

export async function processMediaJob(job: MediaJobPayload): Promise<void> {
  try {
    const fullCaption = job.brand.displayPhone
      ? `${job.details.social_caption}\n\n📞 ${job.brand.displayPhone}`
      : job.details.social_caption;

    if (job.type === 'social-pack') {
      const briefs = job.details.creative_briefs.filter((b) => job.styleIds.includes(b.styleId));
      const results = await Promise.all(
        briefs.map(async (brief) => {
          const imgBuffer = await openRouterService.generateSocialGraphic({
            photoPath: job.photoPath,
            brief,
            details: job.details,
            brand: job.brand,
          });
          const outPath = await mediaStorage.saveBuffer('outputs', '.png', imgBuffer);
          return { brief, outPath };
        })
      );

      for (let i = 0; i < results.length; i++) {
        const { outPath } = results[i];
        const mediaId = await whatsappClient.uploadMedia(outPath, 'image/png');
        const caption = i === results.length - 1 ? fullCaption : job.details.headline;
        await whatsappClient.sendMediaWithCaption(job.phone, mediaId, 'image', caption);
      }

      const primaryOut = results[results.length - 1]?.outPath;
      const shareUrl = primaryOut
        ? formatShareUrl(
            createShareEntry({
              filePath: primaryOut,
              mimeType: 'image/png',
              headline: job.details.headline,
              caption: fullCaption,
            })
          )
        : null;

      if (shareUrl) {
        await whatsappClient.sendCtaUrlButton(
          job.phone,
          'Post to Instagram, Facebook, or save in HD — or forward any image above to *My Status* on WhatsApp.',
          'Share / Save',
          shareUrl
        );
      }

      await whatsappClient.sendReplyButtons(
        job.phone,
        shareUrl
          ? 'Want to regenerate or create a new post?'
          : 'Your social post(s) are ready! Forward any image above to *My Status* to post on WhatsApp Status.',
        DELIVERY_FOLLOWUP_BUTTONS
      );
      return;
    }

    if (job.type === 'ai-video') {
      const prefs = job.details.visual_preferences;
      const walkaroundPlan =
        job.details.video_walkaround_prompt ||
        'Gentle, stabilized cinematic slow push-in and subtle camera pan with natural reflections.';

      let audioInstruction = '';
      if (job.generateAudio) {
        audioInstruction =
          prefs.includeVoiceover && prefs.voiceoverScript
            ? `Audio: clean modern background music paired with a natural presenter voiceover reading: "${prefs.voiceoverScript}".`
            : `Audio: sleek, upbeat instrumental background music and subtle ambient room tone ONLY. Strictly NO spoken voice, NO narration, NO human speech.`;
      }

      const prompt = [
        `Vertical 9:16 commercial showcase video of ${job.details.headline}.`,
        `STRICT REFERENCE FIDELITY: Keep the exact subject(s) from the reference image(s) 100% unchanged—exact same model, paint color, shape, and physical details. Do NOT alter, morph, recolor, or add/remove features on the subject.`,
        job.photoPaths.length > 1
          ? `Smoothly transition across the provided reference photos without modifying any image.`
          : '',
        `Motion: ${walkaroundPlan}`,
        prefs.customVideoDirective ? `User custom motion/style: ${prefs.customVideoDirective}` : '',
        `No text overlays, hex color codes, or watermarks.`,
        audioInstruction,
      ]
        .filter(Boolean)
        .join(' ');

      const mp4Buffer = await openRouterService.generateAiVideo(job.photoPaths, prompt, {
        durationSeconds: job.durationSeconds,
        generateAudio: job.generateAudio,
      });

      let finalMp4Buffer = mp4Buffer;
      if (job.brandingStyle !== 'none') {
        const tempOutPath = path.join(
          os.tmpdir(),
          `promobot-branded-${crypto.randomBytes(6).toString('hex')}.mp4`
        );
        try {
          await applyVideoBranding({
            videoBuffer: mp4Buffer,
            outputPath: tempOutPath,
            brandingStyle: job.brandingStyle,
            brand: job.brand,
            showPhone: prefs.showPhone,
            includeLogo: prefs.includeLogo,
          });
          finalMp4Buffer = await fs.readFile(tempOutPath);
        } finally {
          await fs.rm(tempOutPath, { force: true }).catch(() => undefined);
        }
      }

      const outPath = await mediaStorage.saveBuffer('outputs', '.mp4', finalMp4Buffer);

      const mediaId = await whatsappClient.uploadMedia(outPath, 'video/mp4');
      await whatsappClient.sendMediaWithCaption(job.phone, mediaId, 'video', fullCaption);

      const shareUrl = formatShareUrl(
        createShareEntry({
          filePath: outPath,
          mimeType: 'video/mp4',
          headline: job.details.headline,
          caption: fullCaption,
        })
      );

      if (shareUrl) {
        await whatsappClient.sendCtaUrlButton(
          job.phone,
          'Post to Instagram Reels, Facebook, or save in HD — or forward the video above to *My Status* on WhatsApp.',
          'Share / Save',
          shareUrl
        );
      }

      await whatsappClient.sendReplyButtons(
        job.phone,
        shareUrl
          ? `Your ${job.durationSeconds}s 9:16 Showcase Video is ready! Want to regenerate or start a new post?`
          : `Your ${job.durationSeconds}s 9:16 Showcase Video is ready! Forward it to *My Status* to post on WhatsApp Status.`,
        DELIVERY_FOLLOWUP_BUTTONS
      );
    }
  } catch (err) {
    console.error(`[Worker] Failed ${job.type} job for ${job.phone}:`, err);
    await whatsappClient
      .sendText(
        job.phone,
        `Sorry, we hit an error generating your ${job.type === 'social-pack' ? 'social post' : 'AI video'}. Type *menu* to try again.`
      )
      .catch(() => {});
    throw err;
  }
}
