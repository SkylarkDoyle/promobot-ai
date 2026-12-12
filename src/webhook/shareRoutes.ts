import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';

export interface ShareEntry {
  id: string;
  filePath: string;
  mimeType: string;
  headline: string;
  caption: string;
  createdAt: number;
}

const shareStore = new Map<string, ShareEntry>();

export function createShareEntry(input: Omit<ShareEntry, 'id' | 'createdAt'>): string {
  const now = Date.now();
  const ttlMs = config.TEMP_MEDIA_TTL_HOURS * 3600 * 1000;
  for (const [k, v] of shareStore.entries()) {
    if (now - v.createdAt > ttlMs) {
      shareStore.delete(k);
    }
  }

  const id = crypto.randomBytes(6).toString('hex');
  shareStore.set(id, { ...input, id, createdAt: now });
  return id;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function registerShareRoutes(app: FastifyInstance): void {
  app.get('/share/:id', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const entry = shareStore.get(req.params.id);
    if (!entry) {
      return reply.code(404).type('text/html').send('<h3>This share link has expired. Generate a new post on WhatsApp!</h3>');
    }

    const isVideo = entry.mimeType.startsWith('video/');
    const mediaUrl = `/share/${entry.id}/media`;
    const ext = isVideo ? 'mp4' : 'png';
    const filename = `promobot-${entry.id}.${ext}`;

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(entry.headline)} — PromoBot by NuskAI</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 20px; background: #0b0f19; color: #f8fafc; display: flex; justify-content: center; }
    .card { max-width: 440px; width: 100%; background: #131b2e; border: 1px solid #24304a; border-radius: 16px; padding: 18px; box-sizing: border-box; }
    .media { width: 100%; border-radius: 12px; background: #000; display: block; max-height: 520px; object-fit: contain; }
    h1 { font-size: 18px; margin: 14px 0 8px; }
    .caption { font-size: 14px; color: #cbd5e1; white-space: pre-wrap; background: #0b0f19; padding: 12px; border-radius: 10px; border: 1px solid #1e293b; }
    .actions { display: flex; flex-direction: column; gap: 10px; margin-top: 14px; }
    button, a.btn { width: 100%; padding: 14px; border-radius: 10px; border: none; font-size: 15px; font-weight: 600; cursor: pointer; text-align: center; text-decoration: none; box-sizing: border-box; }
    .primary { background: #d4af37; color: #111827; }
    .secondary { background: #1e293b; color: #f8fafc; }
    .note { font-size: 12px; color: #94a3b8; text-align: center; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    ${isVideo
      ? `<video class="media" src="${mediaUrl}" controls playsinline></video>`
      : `<img class="media" src="${mediaUrl}" alt="${escapeHtml(entry.headline)}" />`
    }
    <h1>${escapeHtml(entry.headline)}</h1>
    <div class="caption" id="cap">${escapeHtml(entry.caption)}</div>
    <div class="actions">
      <button class="primary" id="shareBtn">Share to Instagram / Facebook / WhatsApp</button>
      <button class="secondary" id="copyBtn">Copy Caption</button>
      <a class="btn secondary" href="${mediaUrl}" download="${filename}">Save / Download</a>
    </div>
    <div class="note" id="status">Powered by PromoBot · NuskAI</div>
  </div>
  <script>
    const caption = ${JSON.stringify(entry.caption)};
    const title = ${JSON.stringify(entry.headline)};
    const mediaUrl = ${JSON.stringify(mediaUrl)};
    const mimeType = ${JSON.stringify(entry.mimeType)};
    const filename = ${JSON.stringify(filename)};
    const statusEl = document.getElementById('status');

    document.getElementById('copyBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText(caption);
      statusEl.textContent = 'Caption copied!';
    });

    document.getElementById('shareBtn').addEventListener('click', async () => {
      try {
        statusEl.textContent = 'Preparing media...';
        const res = await fetch(mediaUrl);
        const blob = await res.blob();
        const file = new File([blob], filename, { type: mimeType });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title, text: caption });
          statusEl.textContent = 'Shared!';
        } else if (navigator.share) {
          await navigator.share({ title, text: caption, url: window.location.href });
        } else {
          statusEl.textContent = 'Native share not supported on this browser — use Save / Download above.';
        }
      } catch (err) {
        if (err && err.name !== 'AbortError') {
          statusEl.textContent = 'Could not open share sheet — use Save / Download above.';
        }
      }
    });
  </script>
</body>
</html>`;

    return reply.code(200).type('text/html; charset=utf-8').send(html);
  });

  app.get('/share/:id/media', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const entry = shareStore.get(req.params.id);
    if (!entry) {
      return reply.code(404).send({ error: 'Share link expired' });
    }
    try {
      const buf = await fs.readFile(entry.filePath);
      return reply
        .code(200)
        .header('Content-Type', entry.mimeType)
        .header('Content-Disposition', `inline; filename="${path.basename(entry.filePath)}"`)
        .send(buf);
    } catch {
      return reply.code(404).send({ error: 'Media file no longer available' });
    }
  });
}
