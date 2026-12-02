import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { openRouterService } from '../services/openrouter.js';

const PREVIEW_DIR = path.resolve(process.cwd(), 'output', 'preview');
const SAMPLES_DIR = path.join(PREVIEW_DIR, 'samples');

const LEXUS_SOURCE = {
  filename: 'lexus-suv-exterior.jpg',
  url: 'https://images.unsplash.com/photo-1664427356346-c31b46248e71?auto=format&fit=crop&w=1400&q=85',
};

async function ensureSingleLexusPhoto(): Promise<string> {
  await fs.mkdir(SAMPLES_DIR, { recursive: true });
  const outPath = path.join(SAMPLES_DIR, LEXUS_SOURCE.filename);
  try {
    await fs.access(outPath);
    return outPath;
  } catch {
    console.log(`Downloading ${LEXUS_SOURCE.filename}...`);
    const res = await fetch(LEXUS_SOURCE.url);
    if (!res.ok) {
      throw new Error(`Failed to download ${LEXUS_SOURCE.url}: ${res.status}`);
    }
    const rawBuf = Buffer.from(await res.arrayBuffer());
    await sharp(rawBuf)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toFile(outPath);
    return outPath;
  }
}

async function main() {
  const withVideo = process.argv.includes('--with-video');
  await fs.mkdir(PREVIEW_DIR, { recursive: true });

  const photoPath = await ensureSingleLexusPhoto();
  const brand = {
    businessName: 'Apex Autos Lekki',
    displayPhone: '+234 801 234 5678',
    accentColor: '#D4AF37',
  };

  console.log('1. Extracting copy & 4 dynamic creative briefs via OpenRouter LLM...');
  const details = await openRouterService.extractItemDetails(
    '2019 Lexus RX 350 F-Sport, foreign used, 42M, Lekki Phase 1',
    {
      businessName: brand.businessName,
      businessCategory: 'Car Dealership',
      accentColor: brand.accentColor,
    }
  );
  console.log('Extracted:', JSON.stringify({ headline: details.headline, price: details.price, category: details.category }));

  console.log('2. Generating 4 social graphics in parallel via Nano Banana 2 Lite...');
  const start = Date.now();
  const results = await Promise.all(
    details.creative_briefs.map(async (brief) => {
      const imgBuf = await openRouterService.generateSocialGraphic({
        photoPath,
        brief,
        details,
        brand,
      });
      const outFile = path.join(PREVIEW_DIR, `${brief.styleId}.png`);
      await fs.writeFile(outFile, imgBuf);
      return { styleId: brief.styleId, sizeKb: (imgBuf.length / 1024).toFixed(1) };
    })
  );

  for (const r of results) {
    console.log(`  Rendered ${r.styleId}.png (${r.sizeKb} KB)`);
  }
  console.log(`4 social graphics completed in ${Date.now() - start}ms`);

  if (withVideo) {
    console.log('3. Generating 5s AI Video with native audio via Grok Imagine Video...');
    const vidStart = Date.now();
    const mp4Buf = await openRouterService.generateAiVideo(
      [photoPath],
      `Smooth, realistic cinematic commercial camera pan showcasing: ${details.headline}. Keep the exact vehicle intact, no text overlays.`,
      { durationSeconds: 5, generateAudio: true }
    );
    const vidOut = path.join(PREVIEW_DIR, 'grok-preview.mp4');
    await fs.writeFile(vidOut, mp4Buf);
    console.log(`  Rendered grok-preview.mp4 (${(mp4Buf.length / 1024).toFixed(1)} KB) in ${Date.now() - vidStart}ms`);
  }

  console.log(`\nAll previews saved to: ${PREVIEW_DIR}`);
}

main().catch((err) => {
  console.error('Test harness failed:', err);
  process.exit(1);
});
