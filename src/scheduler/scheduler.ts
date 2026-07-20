import cron from 'node-cron';
import type { WebClient } from '@slack/web-api';
import { getEnv } from '@/config/env';
import { logger } from '@/logging/logger';
import { runEvaluationTick } from '@/scheduler/evaluationJob';

/**
 * Starts the recurring evaluation job on SCHEDULER_INTERVAL_CRON (default
 * hourly). The cron interval controls how often we CHECK; timeWindow.ts
 * controls whether a check tick is allowed to actually SEND anything — most
 * ticks outside the configured notification hour do nothing (spec Section 2:
 * "may run a background evaluation every hour ... but should send nothing
 * when no action is needed").
 */
export function startScheduler(client: WebClient): { stop: () => void } {
  const env = getEnv();
  const task = cron.schedule(env.SCHEDULER_INTERVAL_CRON, () => {
    runEvaluationTick(new Date(), client).catch((err) => {
      logger.error({ err: String(err) }, 'Scheduler tick threw unexpectedly');
    });
  });

  logger.info({ cron: env.SCHEDULER_INTERVAL_CRON }, 'Scheduler started');
  return { stop: () => task.stop() };
}
