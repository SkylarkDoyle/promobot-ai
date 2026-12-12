import type { ParsedIncomingEvent, WhatsAppWebhookPayload } from '../types/whatsapp.js';

/**
 * Extracts normalized user events from a Meta WhatsApp Cloud API webhook payload.
 * Ignores status updates (delivered/read) and non-WhatsApp objects.
 */
export function parseWebhookEvents(payload: WhatsAppWebhookPayload): ParsedIncomingEvent[] {
  if (payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
    return [];
  }

  const events: ParsedIncomingEvent[] = [];

  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      const value = change.value;
      const contacts = value.contacts ?? [];
      const messages = value.messages ?? [];

      for (const msg of messages) {
        const contact = contacts.find((c) => c.wa_id === msg.from);
        const profileName = contact?.profile?.name;

        if (msg.type === 'text' && msg.text?.body) {
          events.push({
            kind: 'text',
            from: msg.from,
            messageId: msg.id,
            text: msg.text.body.trim(),
            profileName,
          });
        } else if (msg.type === 'image' && msg.image?.id) {
          events.push({
            kind: 'image',
            from: msg.from,
            messageId: msg.id,
            mediaId: msg.image.id,
            mimeType: msg.image.mime_type,
            caption: msg.image.caption?.trim(),
            profileName,
          });
        } else if (msg.type === 'interactive' && msg.interactive) {
          if (msg.interactive.type === 'button_reply' && msg.interactive.button_reply) {
            events.push({
              kind: 'button',
              from: msg.from,
              messageId: msg.id,
              id: msg.interactive.button_reply.id,
              title: msg.interactive.button_reply.title,
              profileName,
            });
          } else if (msg.interactive.type === 'list_reply' && msg.interactive.list_reply) {
            events.push({
              kind: 'list',
              from: msg.from,
              messageId: msg.id,
              id: msg.interactive.list_reply.id,
              title: msg.interactive.list_reply.title,
              profileName,
            });
          }
        } else if (msg.type === 'request_welcome') {
          events.push({
            kind: 'welcome',
            from: msg.from,
            messageId: msg.id,
            profileName,
          });
        } else {
          events.push({
            kind: 'unsupported',
            from: msg.from,
            messageId: msg.id,
            rawType: msg.type,
            profileName,
          });
        }
      }
    }
  }

  return events;
}
