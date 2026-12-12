import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import type { ListSection, ReplyButtonOption } from '../types/whatsapp.js';

export class WhatsAppClient {
  private get baseUrl(): string {
    return `https://graph.facebook.com/${config.WHATSAPP_API_VERSION}`;
  }

  private get headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${config.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    };
  }

  private async postMessage(body: Record<string, unknown>): Promise<void> {
    if (!config.WHATSAPP_TOKEN || !config.WHATSAPP_PHONE_NUMBER_ID) {
      console.log('[WhatsApp Mock Send]', JSON.stringify(body, null, 2));
      return;
    }

    const res = await fetch(`${this.baseUrl}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...body,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`WhatsApp API error (${res.status}): ${errText}`);
    }
  }

  async sendText(to: string, body: string): Promise<void> {
    await this.postMessage({
      to,
      type: 'text',
      text: { body },
    });
  }

  async sendReplyButtons(
    to: string,
    bodyText: string,
    buttons: ReplyButtonOption[],
    footerText?: string,
    headerImageUrl?: string
  ): Promise<void> {
    if (buttons.length < 1 || buttons.length > 3) {
      throw new Error(`Reply buttons must have 1–3 options, got ${buttons.length}`);
    }

    await this.postMessage({
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        ...(headerImageUrl
          ? { header: { type: 'image', image: { link: headerImageUrl } } }
          : {}),
        body: { text: bodyText },
        ...(footerText ? { footer: { text: footerText } } : {}),
        action: {
          buttons: buttons.map((b) => ({
            type: 'reply',
            reply: {
              id: b.id,
              title: b.title.slice(0, 20),
            },
          })),
        },
      },
    });
  }

  async sendListMessage(
    to: string,
    bodyText: string,
    buttonLabel: string,
    sections: ListSection[],
    headerText?: string,
    footerText?: string
  ): Promise<void> {
    await this.postMessage({
      to,
      type: 'interactive',
      interactive: {
        type: 'list',
        ...(headerText ? { header: { type: 'text', text: headerText.slice(0, 60) } } : {}),
        body: { text: bodyText },
        ...(footerText ? { footer: { text: footerText.slice(0, 60) } } : {}),
        action: {
          button: buttonLabel.slice(0, 20),
          sections: sections.map((sec) => ({
            title: sec.title.slice(0, 24),
            rows: sec.rows.map((r) => ({
              id: r.id,
              title: r.title.slice(0, 24),
              ...(r.description ? { description: r.description.slice(0, 72) } : {}),
            })),
          })),
        },
      },
    });
  }

  async sendCtaUrlButton(
    to: string,
    bodyText: string,
    buttonLabel: string,
    url: string,
    footerText?: string
  ): Promise<void> {
    await this.postMessage({
      to,
      type: 'interactive',
      interactive: {
        type: 'cta_url',
        body: { text: bodyText },
        ...(footerText ? { footer: { text: footerText.slice(0, 60) } } : {}),
        action: {
          name: 'cta_url',
          parameters: {
            display_text: buttonLabel.slice(0, 20),
            url,
          },
        },
      },
    });
  }

  /**
   * Downloads media from Meta's Graph API by media ID.
   */
  async downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metaRes = await fetch(`${this.baseUrl}/${mediaId}`, {
      headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}` },
    });
    if (!metaRes.ok) {
      throw new Error(`Failed to fetch media URL (${metaRes.status}): ${await metaRes.text()}`);
    }
    const metaJson = (await metaRes.json()) as { url: string; mime_type?: string };

    const fileRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}` },
    });
    if (!fileRes.ok) {
      throw new Error(`Failed to download media binary (${fileRes.status})`);
    }
    const arrayBuf = await fileRes.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuf),
      mimeType: metaJson.mime_type ?? fileRes.headers.get('content-type') ?? 'image/jpeg',
    };
  }

  /**
   * Uploads a local PNG or MP4 file to Meta's Media API and returns the media_id.
   */
  async uploadMedia(filePath: string, mimeType: string): Promise<string> {
    if (!config.WHATSAPP_TOKEN || !config.WHATSAPP_PHONE_NUMBER_ID) {
      console.log(`[WhatsApp Mock Upload] ${filePath} (${mimeType})`);
      return 'mock-media-id';
    }

    const fileBytes = await fs.readFile(filePath);
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append(
      'file',
      new Blob([fileBytes], { type: mimeType }),
      path.basename(filePath)
    );

    const res = await fetch(`${this.baseUrl}/${config.WHATSAPP_PHONE_NUMBER_ID}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}` },
      body: form,
    });

    if (!res.ok) {
      throw new Error(`WhatsApp media upload failed (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as { id: string };
    return data.id;
  }

  async sendMediaWithCaption(
    to: string,
    mediaId: string,
    mediaType: 'image' | 'video',
    caption: string
  ): Promise<void> {
    await this.postMessage({
      to,
      type: mediaType,
      [mediaType]: {
        id: mediaId,
        caption: caption.slice(0, 1024),
      },
    });
  }
}

export const whatsappClient = new WhatsAppClient();
