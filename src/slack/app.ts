import { App, LogLevel } from '@slack/bolt';
import { getEnv } from '@/config/env';
import { logger } from '@/logging/logger';
import { registerCommands } from '@/slack/commands';
import { registerActions } from '@/slack/actions';
import { registerModals } from '@/slack/modals';
import { registerMentionHandler } from '@/slack/mention/appMentionHandler';

export function createSlackApp(): App {
  const env = getEnv();

  const app = new App({
    token: env.SLACK_BOT_TOKEN,
    signingSecret: env.SLACK_SIGNING_SECRET,
    socketMode: env.SLACK_SOCKET_MODE,
    appToken: env.SLACK_SOCKET_MODE ? env.SLACK_APP_TOKEN : undefined,
    logLevel: env.NODE_ENV === 'development' ? LogLevel.INFO : LogLevel.WARN,
  });

  registerCommands(app);
  registerActions(app);
  registerModals(app);
  registerMentionHandler(app);

  // Safe error surface: never leak a raw stack trace back to Slack (spec Section 17).
  app.error(async (error) => {
    logger.error({ err: String(error) }, 'Unhandled Bolt app error');
  });

  return app;
}
