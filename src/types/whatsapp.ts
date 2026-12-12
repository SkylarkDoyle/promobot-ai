export interface WhatsAppWebhookPayload {
  object: string;
  entry?: Array<{
    id: string;
    changes?: Array<{
      field: string;
      value: {
        messaging_product?: string;
        metadata?: {
          display_phone_number: string;
          phone_number_id: string;
        };
        contacts?: Array<{
          profile?: { name?: string };
          wa_id: string;
        }>;
        messages?: WhatsAppIncomingMessage[];
      };
    }>;
  }>;
}

export interface WhatsAppIncomingMessage {
  from: string;
  id: string;
  timestamp: string;
  type: 'text' | 'image' | 'interactive' | 'audio' | 'video' | 'document' | string;
  text?: { body: string };
  image?: { id: string; mime_type?: string; caption?: string };
  interactive?: {
    type: 'button_reply' | 'list_reply';
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
  };
}

export type ParsedIncomingEvent =
  | { kind: 'text'; from: string; messageId: string; text: string; profileName?: string }
  | { kind: 'image'; from: string; messageId: string; mediaId: string; mimeType?: string; caption?: string; profileName?: string }
  | { kind: 'button'; from: string; messageId: string; id: string; title: string; profileName?: string }
  | { kind: 'list'; from: string; messageId: string; id: string; title: string; profileName?: string }
  | { kind: 'welcome'; from: string; messageId: string; profileName?: string }
  | { kind: 'unsupported'; from: string; messageId: string; rawType: string; profileName?: string };

export interface ReplyButtonOption {
  id: string;
  title: string; // Max 20 chars
}

export interface ListRowOption {
  id: string;
  title: string; // Max 24 chars
  description?: string; // Max 72 chars
}

export interface ListSection {
  title: string; // Max 24 chars
  rows: ListRowOption[];
}
