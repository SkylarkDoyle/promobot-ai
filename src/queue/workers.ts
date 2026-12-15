import { DELIVERY_FOLLOWUP_BUTTONS } from '../bot/messages.js';
import { config } from '../config.js';
import { openRouterService } from '../services/openrouter.js';
import { whatsappClient } from '../services/whatsapp.js';
import { mediaStorage } from '../store/mediaStorage.js';
import type { SessionStore } from '../store/sessionStore.js';
import type { MediaJobPayload } from '../types/media.js';
import { createShareEntry } from '../webhook/shareRoutes.js';

function formatShareUrl(shareId: string): string | null {
  if (!config.SHARE_BASE_URL) return null;
  const base = config.SHARE_BASE_URL.replace(/\/+$/, '');
  return `${base}/share/${shareId}`;
}

export async function processMediaJob(
  job: MediaJobPayload,
  deps?: { sessions?: SessionStore }
): Promise<void> {
  try {
    const fullCaption = job.brand.displayPhone
      ? `${job.details.social_caption}\n\n📞 ${job.brand.displayPhone}`
      : job.details.social_caption;

    if (job.type === 'social-pack') {
      const briefs = job.details.creative_briefs.filter((b) => job.styleIds.includes(b.styleId));
      const settled = await Promise.allSettled(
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

      const results = settled
        .filter(
          (r): r is PromiseFulfilledResult<{ brief: (typeof briefs)[number]; outPath: string }> =>
            r.status === 'fulfilled'
        )
        .map((r) => r.value);

      if (results.length === 0) {
        const firstRejected = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        throw firstRejected?.reason ?? new Error('All image generations failed');
      }

      for (let i = 0; i < results.length; i++) {
        const { outPath } = results[i];
        const mediaId = await whatsappClient.uploadMedia(outPath, 'image/png');
        const caption = i === results.length - 1 ? fullCaption : job.details.headline;
        await whatsappClient.sendMediaWithCaption(job.phone, mediaId, 'image', caption);
      }

      const primaryOut = results[results.length - 1]?.outPath;
      if (primaryOut && deps?.sessions) {
        const existingSession = await deps.sessions.get(job.phone);
        if (existingSession) {
          existingSession.lastGeneratedMedia = {
            filePath: primaryOut,
            mimeType: 'image/png',
            headline: job.details.headline,
            caption: fullCaption,
          };
          await deps.sessions.set(existingSession);
        }
      }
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

      const creditsLine =
        typeof job.remainingCredits === 'number'
          ? `\n\n🎟️ *Daily Credits left:* ${job.remainingCredits} / ${config.DAILY_GENERATION_LIMIT}`
          : '';

      await whatsappClient.sendReplyButtons(
        job.phone,
        (shareUrl
          ? 'Want to regenerate or create a new post?'
          : 'Your social post(s) are ready! Forward any image above to *My Status* to post on WhatsApp Status.') +
          creditsLine,
        DELIVERY_FOLLOWUP_BUTTONS
      );
      return;
    }

    if (job.type === 'ai-video') {
      const prefs = job.details.visual_preferences;
      const walkaroundPlan =
        job.details.video_walkaround_prompt ||
        'Natural handheld-stabilized smartphone walkaround moving smoothly around the subject in its real-world setting.';

      let audioInstruction = '';
      if (job.generateAudio) {
        audioInstruction =
          prefs.includeVoiceover && prefs.voiceoverScript
            ? `Audio: clean modern background music paired with a natural presenter voiceover reading: "${prefs.voiceoverScript}".`
            : `Audio: sleek, upbeat instrumental background music and subtle ambient room tone ONLY. Strictly NO spoken voice, NO narration, NO human speech.`;
      }

      const prompt = [
        `Authentic 9:16 handheld-stabilized smartphone walkaround video of ${job.details.headline}, filmed on-site by a person holding a phone in the exact real-world environment shown in the reference photo(s).`,
        `REALISTIC PHONE FOOTAGE STYLE: Keep natural daylight/lighting, real ground, sky, and surroundings from the reference image(s). Do NOT turn this into a glossy studio commercial, showroom ad, or CGI render.`,
        `STRICT REFERENCE FIDELITY: Keep the exact subject(s) from the reference image(s) 100% unchanged—exact same model, paint color, shape, and physical details. Do NOT alter, morph, recolor, or add/remove features on the subject.`,
        job.photoPaths.length > 1
          ? `MULTI-ANGLE CONTINUITY: Reference all ${job.photoPaths.length} provided photos as real angles of the exact same subject, transitioning naturally as one continuous smartphone walkaround recording.`
          : '',
        `Camera motion: ${walkaroundPlan}`,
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
      const outPath = await mediaStorage.saveBuffer('outputs', '.mp4', mp4Buffer);

      const mediaId = await whatsappClient.uploadMedia(outPath, 'video/mp4');
      await whatsappClient.sendMediaWithCaption(job.phone, mediaId, 'video', fullCaption);

      if (deps?.sessions) {
        const existingSession = await deps.sessions.get(job.phone);
        if (existingSession) {
          existingSession.lastGeneratedMedia = {
            filePath: outPath,
            mimeType: 'video/mp4',
            headline: job.details.headline,
            caption: fullCaption,
          };
          await deps.sessions.set(existingSession);
        }
      }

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

      const creditsLine =
        typeof job.remainingCredits === 'number'
          ? `\n\n🎟️ *Daily Credits left:* ${job.remainingCredits} / ${config.DAILY_GENERATION_LIMIT}`
          : '';

      await whatsappClient.sendReplyButtons(
        job.phone,
        (shareUrl
          ? `Your ${job.durationSeconds}s 9:16 Showcase Video is ready! Want to regenerate or start a new post?`
          : `Your ${job.durationSeconds}s 9:16 Showcase Video is ready! Forward it to *My Status* to post on WhatsApp Status.`) +
          creditsLine,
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
