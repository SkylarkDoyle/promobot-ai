import Fastify from 'fastify';
import { Redis } from 'ioredis';
import { BotHandler } from './bot/handler.js';
import { config } from './config.js';
import { createJobQueue } from './queue/queue.js';
import { processMediaJob } from './queue/workers.js';
import { createGuardStore } from './store/guardStore.js';
import { mediaStorage } from './store/mediaStorage.js';
import { createMetaAdsStore } from './store/metaAdsStore.js';
import { createProfileStore } from './store/profileStore.js';
import { createSessionStore } from './store/sessionStore.js';
import { openPromoBotDb } from './store/sqlite.js';
import { registerMetaAuthRoutes } from './webhook/metaAuthRoutes.js';
import { registerShareRoutes } from './webhook/shareRoutes.js';
import { registerWebhookRoutes } from './webhook/routes.js';

async function main() {
  const app = Fastify({ logger: true });

  const redis = config.REDIS_URL ? new Redis(config.REDIS_URL) : undefined;
  const db = redis ? undefined : openPromoBotDb();

  const sessions = createSessionStore(redis);
  const profiles = createProfileStore(redis, db);
  const guards = createGuardStore(redis, db);
  const metaAds = createMetaAdsStore(redis, db);
  const queue = createJobQueue(config.REDIS_URL, (job) => processMediaJob(job, { sessions }));

  const botHandler = new BotHandler({ sessions, profiles, queue, guards, metaAds });

  // Clean up temporary uploads/outputs every 30 minutes (logos/ are preserved)
  const cleanupTimer = setInterval(() => {
    mediaStorage.cleanupTempMedia().catch((err) => {
      app.log.warn({ err }, 'Temp media cleanup failed');
    });
  }, 30 * 60 * 1000);

  app.get('/health', async () => ({
    status: 'ok',
    service: 'promobot-by-nuskai',
    queueMode: config.REDIS_URL ? 'bullmq-redis' : 'in-memory',
    storeMode: redis ? 'redis' : 'sqlite',
    logoStorage: config.R2_ENABLED ? 'cloudflare-r2' : 'local',
  }));

  registerShareRoutes(app);
  registerMetaAuthRoutes(app, { metaAds, sessions });
  registerWebhookRoutes(app, {
    onEvents: (events) => botHandler.handleEvents(events),
  });

  const shutdown = async () => {
    app.log.info('Shutting down...');
    clearInterval(cleanupTimer);
    await queue.close();
    if (redis) await redis.quit();
    if (db) db.close();
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info(
    `PromoBot AI by nuskai listening on http://${config.HOST}:${config.PORT} (${redis ? 'Redis/BullMQ' : 'SQLite/In-Memory'} mode)`
  );
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
