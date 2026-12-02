import crypto from 'node:crypto';
import { config } from '../config.js';

/**
 * Verifies Meta's X-Hub-Signature-256 header against the raw request body.
 */
export function verifyMetaSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!config.WHATSAPP_APP_SECRET) {
    // Allow local testing when app secret is unset in non-production
    return config.NODE_ENV !== 'production';
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const expectedHex = signatureHeader.slice('sha256='.length);
  const computedHex = crypto
    .createHmac('sha256', config.WHATSAPP_APP_SECRET)
    .update(rawBody)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const computedBuf = Buffer.from(computedHex, 'hex');
  if (expectedBuf.length !== computedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, computedBuf);
}
