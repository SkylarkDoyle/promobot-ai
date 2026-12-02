import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import type { ParsedIncomingEvent, WhatsAppWebhookPayload } from '../types/whatsapp.js';
import { parseWebhookEvents } from './parser.js';
import { verifyMetaSignature } from './verify.js';

interface WebhookQuery {
  'hub.mode'?: string;
  'hub.verify_token'?: string;
  'hub.challenge'?: string;
}

export interface WebhookDependencies {
  onEvents: (events: ParsedIncomingEvent[]) => Promise<void>;
}

/**
 * Registers GET /webhook (Meta verification) and POST /webhook (immediate 200 OK + async dispatch).
 */
export function registerWebhookRoutes(app: FastifyInstance, deps: WebhookDependencies): void {
  // Preserve raw body for X-Hub-Signature-256 verification
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    (req as FastifyRequest & { rawBody?: Buffer }).rawBody = body as Buffer;
    try {
      const json = JSON.parse((body as Buffer).toString('utf8'));
      done(null, json);
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.get('/webhook', async (req: FastifyRequest<{ Querystring: WebhookQuery }>, reply: FastifyReply) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === config.WHATSAPP_VERIFY_TOKEN && challenge) {
      return reply.code(200).type('text/plain').send(challenge);
    }

    return reply.code(403).send({ error: 'Verification failed' });
  });

  app.post('/webhook', async (req: FastifyRequest, reply: FastifyReply) => {
    const rawBody = (req as FastifyRequest & { rawBody?: Buffer }).rawBody ?? Buffer.from('');
    const signature = req.headers['x-hub-signature-256'] as string | undefined;

    if (!verifyMetaSignature(rawBody, signature)) {
      req.log.warn('Rejected webhook with invalid X-Hub-Signature-256');
      return reply.code(401).send({ error: 'Invalid signature' });
    }

    const payload = req.body as WhatsAppWebhookPayload;
    const events = parseWebhookEvents(payload);

    // CRITICAL: Acknowledge immediately with 200 OK so Meta never times out
    reply.code(200).send({ status: 'ok' });

    if (events.length > 0) {
      setImmediate(() => {
        deps.onEvents(events).catch((err) => {
          req.log.error({ err }, 'Async webhook event handling failed');
        });
      });
    }
  });
}
