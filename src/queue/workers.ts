import { DELIVERY_FOLLOWUP_BUTTONS } from '../bot/messages.js';
import { openRouterService } from '../services/openrouter.js';
import { whatsappClient } from '../services/whatsapp.js';
import { mediaStorage } from '../store/mediaStorage.js';
import type { MediaJobPayload } from '../types/media.js';

export async function processMediaJob(job: MediaJobPayload): Promise<void> {
  try {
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
        const { brief, outPath } = results[i];
        const mediaId = await whatsappClient.uploadMedia(outPath, 'image/png');
        const caption =
          i === results.length - 1
            ? `${job.details.social_caption}\n\n📞 ${job.brand.displayPhone}`
            : `Option ${i + 1}: ${brief.styleId.replace(/_/g, ' ')}`;
        await whatsappClient.sendMediaWithCaption(job.phone, mediaId, 'image', caption);
      }

      await whatsappClient.sendReplyButtons(
        job.phone,
        'Your social post(s) are ready! Want to regenerate or start a new post?',
        DELIVERY_FOLLOWUP_BUTTONS
      );
      return;
    }

    if (job.type === 'ai-video') {
      const customMotion = job.details.visual_preferences.customVideoDirective;
      const prompt = [
        `Smooth, realistic cinematic commercial showcase of: ${job.details.headline}.`,
        job.photoPaths.length > 1
          ? `Transition seamlessly across the provided reference angles of the exact same subject.`
          : `Smooth camera motion around the subject.`,
        `Keep the exact subject intact, no text overlays.`,
        customMotion ? `Motion/mood: ${customMotion}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const mp4Buffer = await openRouterService.generateAiVideo(job.photoPaths, prompt, {
        durationSeconds: job.durationSeconds,
        generateAudio: job.generateAudio,
      });
      const outPath = await mediaStorage.saveBuffer('outputs', '.mp4', mp4Buffer);

      const mediaId = await whatsappClient.uploadMedia(outPath, 'video/mp4');
      await whatsappClient.sendMediaWithCaption(
        job.phone,
        mediaId,
        'video',
        `${job.details.social_caption}\n\n📞 ${job.brand.displayPhone}`
      );
      await whatsappClient.sendReplyButtons(
        job.phone,
        `Your ${job.durationSeconds}s AI Video is ready! Want to regenerate or start a new post?`,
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
