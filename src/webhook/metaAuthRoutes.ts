import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { AD_CITY_BUTTONS, AD_CONNECT_FALLBACK_BUTTONS } from '../bot/messages.js';
import { config } from '../config.js';
import { metaAdsService } from '../services/metaAds.js';
import { whatsappClient } from '../services/whatsapp.js';
import type { MetaAdsStore } from '../store/metaAdsStore.js';
import type { SessionStore } from '../store/sessionStore.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface PageOptions {
  title: string;
  badgeText: string;
  badgeTone: 'gold' | 'green' | 'red';
  heading: string;
  bodyHtml: string;
  extraScript?: string;
}

function renderPromoBotPage(opts: PageOptions): string {
  const badgeStyles: Record<PageOptions['badgeTone'], string> = {
    gold: 'background:rgba(240,196,54,0.14);color:#F0C436;border:1px solid rgba(240,196,54,0.35);',
    green: 'background:rgba(34,197,94,0.14);color:#4ADE80;border:1px solid rgba(34,197,94,0.35);',
    red: 'background:rgba(248,113,113,0.14);color:#F87171;border:1px solid rgba(248,113,113,0.35);',
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(opts.title)} — PromoBot by NuskAI</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: #0B1228;
      color: #F8FAFC;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      -webkit-font-smoothing: antialiased;
    }
    .wrap {
      width: 100%;
      max-width: 420px;
    }
    .brand-bar {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 18px;
      padding: 0 4px;
    }
    .brand-logo {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      object-fit: cover;
      border: 1.5px solid rgba(240, 196, 54, 0.55);
      background: #0B1228;
    }
    .brand-name {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
      color: #F8FAFC;
    }
    .brand-sub {
      font-size: 12px;
      color: #94A3B8;
      margin-top: 1px;
    }
    .card {
      background: #121B36;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 16px;
      padding: 24px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
    }
    .pill {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      margin-bottom: 14px;
      ${badgeStyles[opts.badgeTone]}
    }
    h1 {
      margin: 0 0 10px;
      font-size: 21px;
      line-height: 1.3;
      letter-spacing: -0.02em;
      color: #FFFFFF;
    }
    p {
      margin: 0 0 14px;
      color: #CBD5E1;
      font-size: 14.5px;
      line-height: 1.6;
    }
    p:last-child { margin-bottom: 0; }
    .meta-box {
      background: #0B1228;
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 12px;
      padding: 12px 14px;
      margin: 16px 0;
      font-size: 13.5px;
      color: #E2E8F0;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
    }
    .meta-label { color: #94A3B8; }
    .btn {
      display: block;
      width: 100%;
      border: 0;
      border-radius: 12px;
      padding: 14px 18px;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
      text-align: center;
      text-decoration: none;
      transition: transform 0.12s ease, opacity 0.12s ease;
    }
    .btn:active { transform: scale(0.99); }
    .btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-gold {
      background: #F0C436;
      color: #0B1228;
    }
    .btn-ghost {
      margin-top: 10px;
      background: transparent;
      color: #CBD5E1;
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    .status-note {
      margin-top: 14px;
      font-size: 13px;
      color: #94A3B8;
      text-align: center;
      min-height: 18px;
    }
    .status-note.ok { color: #4ADE80; font-weight: 600; }
    .status-note.err { color: #F87171; }
    .foot {
      margin-top: 14px;
      text-align: center;
      font-size: 12px;
      color: #64748B;
    }
  </style>
</head>
<body>
  <main class="wrap">
    <div class="brand-bar">
      <img class="brand-logo" src="${escapeHtml(config.WELCOME_IMAGE_URL)}" alt="PromoBot logo" />
      <div>
        <div class="brand-name">PromoBot</div>
        <div class="brand-sub">by NuskAI · WhatsApp Ad Studio</div>
      </div>
    </div>
    <section class="card">
      <div class="pill">${escapeHtml(opts.badgeText)}</div>
      <h1>${escapeHtml(opts.heading)}</h1>
      ${opts.bodyHtml}
    </section>
    <div class="foot">Secured via Meta Official SDK · Link expires in 15 minutes</div>
  </main>
  ${opts.extraScript ?? ''}
</body>
</html>`;
}

export function registerMetaAuthRoutes(
  app: FastifyInstance,
  deps: { metaAds: MetaAdsStore; sessions: SessionStore }
): void {
  // OAuth callback for Facebook Login for Business
  app.get<{
    Querystring: {
      code?: string;
      state?: string;
      error?: string;
      error_description?: string;
    };
  }>('/auth/meta/callback', async (request, reply) => {
    const { code, state, error, error_description: errorDescription } = request.query;

    if (error) {
      return reply
        .code(400)
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Connection Cancelled',
            badgeText: 'Cancelled',
            badgeTone: 'red',
            heading: 'Facebook connection cancelled',
            bodyHtml: `<p>${escapeHtml(
              errorDescription ||
                'No changes were made. Return to WhatsApp anytime to reconnect or tap Let Us Handle It.'
            )}</p>`,
          })
        );
    }

    if (!code || !state) {
      return reply
        .code(400)
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Invalid Link',
            badgeText: 'Invalid Request',
            badgeTone: 'red',
            heading: 'Missing authorization details',
            bodyHtml: `<p>Please return to WhatsApp and tap <strong>Connect Facebook &amp; IG</strong> for a fresh link.</p>`,
          })
        );
    }

    const phone = await deps.metaAds.consumeOAuthState(state);
    if (!phone) {
      return reply
        .code(400)
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Link Expired',
            badgeText: 'Expired',
            badgeTone: 'red',
            heading: 'This connection link expired',
            bodyHtml: `<p>For your security, connection links expire after 15 minutes. Return to WhatsApp and tap <strong>Connect Facebook &amp; IG</strong> to get a new one.</p>`,
          })
        );
    }

    try {
      const accessToken = await metaAdsService.exchangeCodeForToken(code);
      const assets = await metaAdsService.fetchUserAssets(accessToken);

      await deps.metaAds.setConnection({
        phone,
        metaUserId: assets.metaUserId,
        accessToken,
        adAccountId: assets.adAccountId,
        adAccountName: assets.adAccountName,
        adAccountCurrency: assets.adAccountCurrency,
        pageId: assets.pageId,
        pageName: assets.pageName,
        pageAccessToken: assets.pageAccessToken,
        instagramActorId: assets.instagramActorId,
        connectedAt: Date.now(),
      });

      const funding = await metaAdsService
        .checkAdAccountFunding(assets.adAccountId, accessToken)
        .catch(() => ({ hasFundingSource: true, displayString: undefined }));

      const session = await deps.sessions.get(phone);
      const igNote = assets.instagramActorId ? ' + Instagram' : ' (Facebook only — no IG linked)';

      if (!funding.hasFundingSource && config.META_APP_ID && config.SHARE_BASE_URL) {
        const billingToken = await deps.metaAds.createBillingToken(phone);
        const billingPath = `/ads/billing/${billingToken}`;
        const billingUrl = `${config.SHARE_BASE_URL.replace(/\/+$/, '')}${billingPath}`;

        await whatsappClient
          .sendCtaUrlButton(
            phone,
            `✅ *Meta Account Connected!* (${assets.pageName}${igNote})\n\n` +
              `One last step: your Ad Account (*${assets.adAccountName}*) has no card or payment method yet.\n` +
              `Tap below to add one securely via Meta without leaving your phone:`,
            'Add Payment Method',
            billingUrl
          )
          .catch((err) => app.log.warn({ err }, 'Failed sending WhatsApp billing CTA'));

        await whatsappClient
          .sendReplyButtons(
            phone,
            'Or if your card does not work on Meta, let our team handle it for you:',
            AD_CONNECT_FALLBACK_BUTTONS
          )
          .catch(() => {});

        return reply
          .type('text/html')
          .send(
            renderPromoBotPage({
              title: 'Add Ad Payment Method',
              badgeText: 'Step 2 of 2',
              badgeTone: 'gold',
              heading: 'Account connected — add billing next',
              bodyHtml:
                `<p>Your Page and Ad Account are linked. Add a payment card to <strong>${escapeHtml(
                  assets.adAccountName
                )}</strong> so Meta can run your ads.</p>` +
                `<a class="btn btn-gold" href="${escapeHtml(billingPath)}">Continue to Add Payment Method</a>`,
            })
          );
      }

      if (session?.lastGeneratedMedia) {
        session.state = 'AD_CHOOSE_CITY';
        session.adDraft = {};
        await deps.sessions.set(session);

        await whatsappClient
          .sendReplyButtons(
            phone,
            `✅ *Meta Ads Connected!*\n` +
              `• Page: *${assets.pageName}*${igNote}\n` +
              `• Ad Account: *${assets.adAccountName}* (${assets.adAccountCurrency})\n\n` +
              `Where should we show your ad for *${session.lastGeneratedMedia.headline}*?\n_(Pick a city or type any city in Nigeria)_`,
            AD_CITY_BUTTONS
          )
          .catch((err) => app.log.warn({ err }, 'Failed sending WhatsApp post-OAuth prompt'));
      } else {
        await whatsappClient
          .sendText(
            phone,
            `✅ *Meta Ads Connected!*\n` +
              `• Page: *${assets.pageName}*${igNote}\n` +
              `• Ad Account: *${assets.adAccountName}* (${assets.adAccountCurrency})\n\n` +
              `You're all set! Create any post or video and tap *Promote FB & IG* to launch.`
          )
          .catch((err) => app.log.warn({ err }, 'Failed sending WhatsApp OAuth confirmation'));
      }

      return reply
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Connected',
            badgeText: '✓ Connected',
            badgeTone: 'green',
            heading: 'Facebook & Instagram connected',
            bodyHtml:
              `<div class="meta-box">` +
              `<div class="meta-row"><span class="meta-label">Page</span><strong>${escapeHtml(assets.pageName)}</strong></div>` +
              `<div class="meta-row"><span class="meta-label">Ad Account</span><strong>${escapeHtml(assets.adAccountName)} (${escapeHtml(assets.adAccountCurrency)})</strong></div>` +
              `</div>` +
              `<p>You can close this window and continue directly in WhatsApp.</p>`,
          })
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to link your Meta account.';
      app.log.error({ err }, 'Meta OAuth callback error');
      await whatsappClient
        .sendText(phone, `Could not finish connecting your Meta Ad Account: ${msg}`)
        .catch(() => {});

      return reply
        .code(400)
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Connection Failed',
            badgeText: 'Action Needed',
            badgeTone: 'red',
            heading: 'Could not connect Meta account',
            bodyHtml: `<p>${escapeHtml(msg)}</p><p>Return to WhatsApp to try again or choose <strong>Let Us Handle It</strong>.</p>`,
          })
        );
    }
  });

  // Expiring PromoBot billing page wrapping Meta's official ads_payment dialog
  app.get<{ Params: { token: string } }>('/ads/billing/:token', async (req, reply) => {
    const phone = await deps.metaAds.getBillingTokenPhone(req.params.token);
    if (!phone) {
      return reply
        .code(400)
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Billing Link Expired',
            badgeText: 'Expired',
            badgeTone: 'red',
            heading: 'This billing link expired',
            bodyHtml: `<p>For security, payment setup links expire after 15 minutes. Return to WhatsApp and tap <strong>Promote FB &amp; IG</strong> for a fresh link.</p>`,
          })
        );
    }

    const conn = await deps.metaAds.getConnection(phone);
    if (!conn || !config.META_APP_ID) {
      return reply
        .code(400)
        .type('text/html')
        .send(
          renderPromoBotPage({
            title: 'Account Not Found',
            badgeText: 'Reconnect',
            badgeTone: 'red',
            heading: 'Meta Ad Account not linked',
            bodyHtml: `<p>Please return to WhatsApp and reconnect your Facebook &amp; Instagram account first.</p>`,
          })
        );
    }

    const numericAccountId = conn.adAccountId.replace(/^act_/, '');
    const safeToken = escapeHtml(req.params.token);
    const safeAppId = escapeHtml(config.META_APP_ID);
    const safeVersion = escapeHtml(config.WHATSAPP_API_VERSION);

    return reply.type('text/html').send(
      renderPromoBotPage({
        title: 'Add Ad Payment Method',
        badgeText: 'Ad Account Billing',
        badgeTone: 'gold',
        heading: 'Add a payment method',
        bodyHtml:
          `<p>Add a card or payment method directly to your Meta Ad Account via Meta’s secure popup—no need to open Meta Ads Manager.</p>` +
          `<div class="meta-box">` +
          `<div class="meta-row"><span class="meta-label">Page</span><strong>${escapeHtml(conn.pageName)}</strong></div>` +
          `<div class="meta-row"><span class="meta-label">Ad Account</span><strong>${escapeHtml(conn.adAccountName)} (${escapeHtml(conn.adAccountCurrency)})</strong></div>` +
          `</div>` +
          `<button id="payBtn" class="btn btn-gold" type="button" disabled>Loading Meta Secure Popup...</button>` +
          `<button id="checkBtn" class="btn btn-ghost" type="button" style="display:none;">I’ve Added It — Verify Now</button>` +
          `<div id="statusNote" class="status-note"></div>`,
        extraScript: `
<script>
  const payBtn = document.getElementById('payBtn');
  const checkBtn = document.getElementById('checkBtn');
  const statusNote = document.getElementById('statusNote');
  let sdkReady = false;

  async function verifyBilling() {
    statusNote.className = 'status-note';
    statusNote.textContent = 'Checking your Meta Ad Account...';
    try {
      const res = await fetch('/ads/billing/${safeToken}/verify', { method: 'POST' });
      const data = await res.json();
      if (data.verified) {
        statusNote.className = 'status-note ok';
        statusNote.textContent = '✓ Payment method verified! Return to WhatsApp to launch your ad.';
        payBtn.style.display = 'none';
        checkBtn.style.display = 'none';
      } else {
        statusNote.className = 'status-note err';
        statusNote.textContent = data.message || 'No payment method detected yet. Try again or tap Let Us Handle It in WhatsApp.';
        checkBtn.style.display = 'block';
      }
    } catch {
      statusNote.className = 'status-note err';
      statusNote.textContent = 'Could not verify right now. Please tap Verify Now.';
      checkBtn.style.display = 'block';
    }
  }

  window.fbAsyncInit = function() {
    FB.init({
      appId: '${safeAppId}',
      cookie: true,
      xfbml: false,
      version: '${safeVersion}'
    });
    sdkReady = true;
    payBtn.disabled = false;
    payBtn.textContent = 'Add Card or Payment Method';
  };

  (function(d, s, id){
    var js, fjs = d.getElementsByTagName(s)[0];
    if (d.getElementById(id)) return;
    js = d.createElement(s); js.id = id;
    js.src = 'https://connect.facebook.net/en_US/sdk.js';
    fjs.parentNode.insertBefore(js, fjs);
  }(document, 'script', 'facebook-jssdk'));

  payBtn.addEventListener('click', function() {
    if (!sdkReady) return;
    statusNote.className = 'status-note';
    statusNote.textContent = '';
    FB.ui({
      method: 'ads_payment',
      account_id: '${escapeHtml(numericAccountId)}',
      display: 'popup'
    }, function() {
      verifyBilling();
    });
  });

  checkBtn.addEventListener('click', verifyBilling);
</script>`,
      })
    );
  });

  app.post<{ Params: { token: string } }>('/ads/billing/:token/verify', async (req, reply) => {
    const phone = await deps.metaAds.getBillingTokenPhone(req.params.token);
    if (!phone) {
      return reply.code(400).send({ verified: false, message: 'Link expired.' });
    }
    const conn = await deps.metaAds.getConnection(phone);
    if (!conn) {
      return reply.code(400).send({ verified: false, message: 'Meta account not found.' });
    }

    try {
      const funding = await metaAdsService.checkAdAccountFunding(conn.adAccountId, conn.accessToken);
      if (!funding.hasFundingSource) {
        return reply.send({
          verified: false,
          message: 'No payment method detected yet. Add a card or return to WhatsApp and tap Let Us Handle It.',
        });
      }

      await deps.metaAds.deleteBillingToken(req.params.token);
      const session = await deps.sessions.get(phone);
      const methodLabel = funding.displayString ? ` (${funding.displayString})` : '';

      if (session?.lastGeneratedMedia) {
        session.state = 'AD_CHOOSE_CITY';
        session.adDraft = {};
        await deps.sessions.set(session);

        await whatsappClient
          .sendReplyButtons(
            phone,
            `✅ *Payment Method Verified!*${methodLabel}\n\n` +
              `Where should we show your ad for *${session.lastGeneratedMedia.headline}*?\n_(Pick a city or type any city in Nigeria)_`,
            AD_CITY_BUTTONS
          )
          .catch(() => {});
      } else {
        await whatsappClient
          .sendText(
            phone,
            `✅ *Payment Method Verified!*${methodLabel}\n\nYou're ready to launch Facebook & Instagram ads from WhatsApp.`
          )
          .catch(() => {});
      }

      return reply.send({ verified: true, displayString: funding.displayString });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify billing status.';
      return reply.code(500).send({ verified: false, message: msg });
    }
  });

  // Meta Deauthorize callback URL
  app.post<{ Body: { signed_request?: string } }>('/auth/meta/deauthorize', async (req, reply) => {
    const signedRequest = req.body?.signed_request;
    if (signedRequest) {
      const parsed = metaAdsService.parseSignedRequest(signedRequest);
      if (parsed?.user_id) {
        await deps.metaAds.deleteByMetaUserId(parsed.user_id);
      }
    }
    return reply.send({ success: true });
  });

  // Meta Data Deletion Request URL
  app.post<{ Body: { signed_request?: string } }>('/auth/meta/data-deletion', async (req, reply) => {
    const signedRequest = req.body?.signed_request;
    const confirmationCode = crypto.randomBytes(8).toString('hex');
    if (signedRequest) {
      const parsed = metaAdsService.parseSignedRequest(signedRequest);
      if (parsed?.user_id) {
        await deps.metaAds.deleteByMetaUserId(parsed.user_id);
      }
    }
    const base = config.SHARE_BASE_URL?.replace(/\/+$/, '') ?? 'https://nuskai.dev';
    return reply.send({
      url: `${base}/auth/meta/deletion-status/${confirmationCode}`,
      confirmation_code: confirmationCode,
    });
  });

  app.get<{ Params: { code: string } }>('/auth/meta/deletion-status/:code', async (req, reply) => {
    return reply
      .type('text/html')
      .send(
        renderPromoBotPage({
          title: 'Data Deletion Confirmed',
          badgeText: '✓ Deleted',
          badgeTone: 'green',
          heading: 'Data deletion confirmed',
          bodyHtml: `<p>Confirmation code: <strong>${escapeHtml(
            req.params.code
          )}</strong>. Your Meta OAuth tokens and ad account link have been removed from PromoBot.</p>`,
        })
      );
  });
}
