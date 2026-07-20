import { getEnv } from '@/config/env';
import { logger } from '@/logging/logger';
import { createSlackApp } from '@/slack/app';
import { startScheduler } from '@/scheduler/scheduler';
import { startPhotoServer } from '@/storage/photoServer';
import { prisma } from '@/db/client';

async function main() {
  const env = getEnv();
  const app = createSlackApp();

  await app.start();
  logger.info({ socketMode: env.SLACK_SOCKET_MODE }, 'Plant Care Slack Agent started');

  const photoServer = startPhotoServer();
  const scheduler = startScheduler(app.client);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    scheduler.stop();
    photoServer.stop();
    await app.stop();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err: String(err) }, 'Fatal startup error');
  process.exit(1);
});
