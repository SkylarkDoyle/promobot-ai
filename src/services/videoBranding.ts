import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpeg from 'fluent-ffmpeg';
import sharp from 'sharp';
import { config } from '../config.js';
import { mediaStorage } from '../store/mediaStorage.js';
import type { VideoBrandingStyle } from '../types/media.js';
import type { BrandProfile } from '../types/session.js';

if (config.FFMPEG_PATH) {
  ffmpeg.setFfmpegPath(config.FFMPEG_PATH);
}
if (config.FFPROBE_PATH) {
  ffmpeg.setFfprobePath(config.FFPROBE_PATH);
}

export interface VideoBrandingOptions {
  videoBuffer: Buffer;
  outputPath: string;
  brandingStyle: VideoBrandingStyle;
  brand: Pick<BrandProfile, 'businessName' | 'displayPhone' | 'accentColor' | 'logoPath'>;
  showPhone: boolean;
  includeLogo: boolean;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function sanitizeHexColor(hex?: string): string {
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return hex.trim();
  }
  return '#D4AF37';
}

async function loadLogoDataUri(logoPath: string | undefined, size: number): Promise<string | null> {
  if (!logoPath) return null;
  try {
    const raw = await mediaStorage.readLogo(logoPath);
    const pngBuffer = await sharp(raw)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    return `data:image/png;base64,${pngBuffer.toString('base64')}`;
  } catch (err) {
    console.warn('[VideoBranding] Failed to load brand logo, continuing without logo:', err);
    return null;
  }
}

async function renderStripPng(
  brand: VideoBrandingOptions['brand'],
  showPhone: boolean,
  includeLogo: boolean,
  outPath: string
): Promise<void> {
  const width = 720;
  const height = 120;
  const accent = sanitizeHexColor(brand.accentColor);
  const logoUri = includeLogo ? await loadLogoDataUri(brand.logoPath, 76) : null;

  const businessName = escapeXml(brand.businessName.trim() || 'PromoBot Business');
  const phoneText = showPhone && brand.displayPhone.trim() ? escapeXml(brand.displayPhone.trim()) : '';

  const textX = logoUri ? 124 : 32;
  const nameY = phoneText ? 54 : 68;

  const svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${width}" height="${height}" fill="#111318" />
  <rect width="${width}" height="4" fill="${accent}" />
  ${
    logoUri
      ? `<rect x="28" y="20" width="80" height="80" rx="12" fill="#1C2029" />
         <image href="${logoUri}" x="30" y="22" width="76" height="76" preserveAspectRatio="xMidYMid meet" />`
      : ''
  }
  <text x="${textX}" y="${nameY}" fill="#FFFFFF" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="bold">${businessName}</text>
  ${
    phoneText
      ? `<text x="${textX}" y="90" fill="${accent}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="bold">${phoneText}</text>`
      : ''
  }
</svg>`;

  await sharp(Buffer.from(svg)).png().toFile(outPath);
}

async function renderEndCardPng(
  brand: VideoBrandingOptions['brand'],
  showPhone: boolean,
  includeLogo: boolean,
  outPath: string
): Promise<void> {
  const width = 720;
  const height = 1280;
  const accent = sanitizeHexColor(brand.accentColor);
  const logoUri = includeLogo ? await loadLogoDataUri(brand.logoPath, 180) : null;

  const businessName = escapeXml(brand.businessName.trim() || 'PromoBot Business');
  const phoneText = showPhone && brand.displayPhone.trim() ? escapeXml(brand.displayPhone.trim()) : '';

  const nameY = logoUri ? 690 : 590;
  const phoneY = nameY + 64;

  const svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${width}" height="${height}" fill="#0F1117" />
  <rect x="60" y="420" width="600" height="4" rx="2" fill="${accent}" opacity="0.85" />
  ${
    logoUri
      ? `<rect x="260" y="460" width="200" height="200" rx="24" fill="#1A1E28" />
         <image href="${logoUri}" x="270" y="470" width="180" height="180" preserveAspectRatio="xMidYMid meet" />`
      : ''
  }
  <text x="360" y="${nameY}" text-anchor="middle" fill="#FFFFFF" font-family="DejaVu Sans, Arial, sans-serif" font-size="40" font-weight="bold">${businessName}</text>
  ${
    phoneText
      ? `<rect x="160" y="${phoneY - 38}" width="400" height="58" rx="29" fill="${accent}" />
         <text x="360" y="${phoneY}" text-anchor="middle" fill="#111318" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="bold">${phoneText}</text>`
      : ''
  }
  <rect x="60" y="856" width="600" height="4" rx="2" fill="${accent}" opacity="0.85" />
</svg>`;

  await sharp(Buffer.from(svg)).png().toFile(outPath);
}

function probeHasAudio(filePath: string): Promise<boolean> {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err || !data?.streams) {
        resolve(false);
        return;
      }
      resolve(data.streams.some((stream) => stream.codec_type === 'audio'));
    });
  });
}

function runFfmpegCommand(command: ffmpeg.FfmpegCommand): Promise<void> {
  return new Promise((resolve, reject) => {
    command
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

export async function applyVideoBranding(options: VideoBrandingOptions): Promise<void> {
  const { videoBuffer, outputPath, brandingStyle, brand, showPhone, includeLogo } = options;

  if (brandingStyle === 'none') {
    await fs.writeFile(outputPath, videoBuffer);
    return;
  }

  const tempId = crypto.randomBytes(6).toString('hex');
  const tempDir = path.join(os.tmpdir(), `promobot-brand-${tempId}`);
  await fs.mkdir(tempDir, { recursive: true });

  const inputVideoPath = path.join(tempDir, 'input.mp4');
  const overlayImagePath = path.join(tempDir, 'overlay.png');

  try {
    await fs.writeFile(inputVideoPath, videoBuffer);
    const hasAudio = await probeHasAudio(inputVideoPath);

    if (brandingStyle === 'strip') {
      await renderStripPng(brand, showPhone, includeLogo, overlayImagePath);

      const cmd = ffmpeg()
        .input(inputVideoPath)
        .input(overlayImagePath)
        .complexFilter([
          '[0:v]scale=720:-2,setsar=1[vid]',
          '[1:v]scale=720:120,setsar=1[bar]',
          '[vid][bar]vstack=inputs=2[v]',
        ])
        .outputOptions([
          '-map',
          '[v]',
          ...(hasAudio ? ['-map', '0:a', '-c:a', 'copy'] : ['-an']),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-threads',
          '2',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
        ])
        .output(outputPath);

      await runFfmpegCommand(cmd);
      return;
    }

    await renderEndCardPng(brand, showPhone, includeLogo, overlayImagePath);

    const cmd = ffmpeg()
      .input(inputVideoPath)
      .input(overlayImagePath)
      .inputOptions(['-loop', '1', '-t', '2']);

    if (hasAudio) {
      cmd.input('anullsrc=channel_layout=stereo:sample_rate=44100').inputOptions(['-f', 'lavfi', '-t', '2']);
      cmd
        .complexFilter([
          '[0:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v0]',
          '[1:v]scale=720:1280,setsar=1,fps=30,format=yuv420p[v1]',
          '[v0][0:a][v1][2:a]concat=n=2:v=1:a=1[v][a]',
        ])
        .outputOptions([
          '-map',
          '[v]',
          '-map',
          '[a]',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-threads',
          '2',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
        ]);
    } else {
      cmd
        .complexFilter([
          '[0:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v0]',
          '[1:v]scale=720:1280,setsar=1,fps=30,format=yuv420p[v1]',
          '[v0][v1]concat=n=2:v=1:a=0[v]',
        ])
        .outputOptions([
          '-map',
          '[v]',
          '-an',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-threads',
          '2',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
        ]);
    }

    await runFfmpegCommand(cmd.output(outputPath));
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
