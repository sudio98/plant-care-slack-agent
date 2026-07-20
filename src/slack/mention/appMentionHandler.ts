import type { App } from '@slack/bolt';
import { getEnv } from '@/config/env';
import { logger } from '@/logging/logger';
import { classifyMentionIntent, resolvePlantsFromText } from '@/slack/mention/plantTextResolver';
import { parseWateringAmount } from '@/schemas/commands';
import { recordWatering } from '@/services/wateringService';
import { evaluatePlantStatus } from '@/services/statusService';
import { explainPlantStatus } from '@/llm/explainStatus';
import {
  openOrReuseHealthCase,
  runHealthAssessment,
  buildHealthAssessmentContext,
} from '@/services/healthCaseService';
import { buildHealthAssessmentBlocks } from '@/slack/blockKit/healthMessages';
import { resolvePhotoBlockElement, registerSlackPhoto } from '@/services/photoStorageService';

interface SlackMentionFile {
  id: string;
  url_private: string;
  mimetype: string;
}

async function downloadFileAsBase64(url: string): Promise<string> {
  const env = getEnv();
  const response = await fetch(url, { headers: { Authorization: `Bearer ${env.SLACK_BOT_TOKEN}` } });
  if (!response.ok) throw new Error(`Failed to download Slack file: HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return buffer.toString('base64');
}

function mediaTypeFromMimetype(mimetype: string): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | null {
  if (mimetype.includes('jpeg') || mimetype.includes('jpg')) return 'image/jpeg';
  if (mimetype.includes('png')) return 'image/png';
  if (mimetype.includes('gif')) return 'image/gif';
  if (mimetype.includes('webp')) return 'image/webp';
  return null;
}

/**
 * Routes free-text @-mentions to the right workflow. Plant/intent resolution
 * is deliberately simple pattern matching (see plantTextResolver.ts) — the
 * LLM is only used downstream, inside the already-deterministic watering
 * decision engine's explanation step or the health-assessment workflow, never
 * for picking which plant a message is about.
 */
export function registerMentionHandler(app: App): void {
  app.event('app_mention', async ({ event, client, say }) => {
    const text = event.text ?? '';
    const files = ((event as unknown as { files?: SlackMentionFile[] }).files ?? []).filter((f) =>
      f.mimetype?.startsWith('image/'),
    );

    const { matches } = await resolvePlantsFromText(text);
    if (matches.length === 0) {
      await say({
        text: "I couldn't tell which plant you mean — try including its name (e.g. Tropic Snow) or `/plants` to see the list.",
        thread_ts: event.ts,
      });
      return;
    }
    if (matches.length > 1) {
      await say({
        text: `That could be any of: ${matches.map((m) => m.displayName).join(', ')}. Could you be more specific?`,
        thread_ts: event.ts,
      });
      return;
    }
    const plant = matches[0]!;
    const intent = classifyMentionIntent(text);

    try {
      if (intent === 'photo_association' && files.length > 0) {
        for (const file of files) {
          await registerSlackPhoto({
            plantId: plant.id,
            slackFileId: file.id,
            slackFileUrl: file.url_private,
            uploadedBySlackId: event.user ?? 'unknown',
            source: 'slack_upload',
          });
        }
        await say({ text: `📸 Saved a new photo for *${plant.displayName}* as its latest reference photo.`, thread_ts: event.ts });
        return;
      }

      if (intent === 'watered') {
        const parsedAmount = parseWateringAmount(text);
        const { statusResult } = await recordWatering({
          plantId: plant.id,
          wateredAt: new Date(),
          amountMl: parsedAmount.amountMl,
          amountApprox: parsedAmount.amountApprox,
          wateredUntilDrainage: parsedAmount.wateredUntilDrainage,
          drainageObserved: parsedAmount.wateredUntilDrainage ? 'FULL' : 'UNKNOWN',
          waterLeftInSaucer: false,
          note: null,
          recordedBySlackId: event.user ?? 'unknown',
          source: 'slack_command',
        });
        await say({
          text: `✅ Recorded a watering for *${plant.displayName}*${statusResult.estimatedNextCheckDate ? ` — next estimated soil check: ${statusResult.estimatedNextCheckDate}` : ''}.`,
          thread_ts: event.ts,
        });
        return;
      }

      if (intent === 'health_concern' || files.length > 0) {
        const images = [];
        for (const file of files) {
          const mediaType = mediaTypeFromMimetype(file.mimetype);
          if (!mediaType) continue;
          images.push({ mediaType, base64Data: await downloadFileAsBase64(file.url_private) });
        }

        const { healthCase } = await openOrReuseHealthCase({
          plantId: plant.id,
          openedBySlackId: event.user ?? 'unknown',
          entryPoint: 'mention',
          slackChannelId: event.channel,
          slackThreadTs: event.ts,
        });
        const context = await buildHealthAssessmentContext(plant.id, {
          userReportedSymptoms: text,
          images: images.length > 0 ? images : undefined,
        });
        const { result, usedFallback } = await runHealthAssessment({
          healthCaseId: healthCase.id,
          context,
          actorSlackId: event.user ?? 'unknown',
        });
        const photo = await resolvePhotoBlockElement(plant.id, plant.displayName);

        await client.chat.postMessage({
          channel: event.channel,
          thread_ts: event.ts,
          blocks: buildHealthAssessmentBlocks({ plantId: plant.id, displayName: plant.displayName, assessment: result, usedFallback, photo }),
          text: `Health check for ${plant.displayName}`,
        });
        return;
      }

      // status_query or unknown: report the already-computed, deterministic status.
      const status = await evaluatePlantStatus(plant.id, new Date());
      const explanation = await explainPlantStatus(plant.displayName, status);
      await say({
        text: `*${plant.displayName}*: ${status.status} (confidence: ${status.confidence}). ${explanation}`,
        thread_ts: event.ts,
      });
    } catch (err) {
      logger.error({ err: String(err), plantId: plant.id }, 'Error handling app_mention');
      await say({ text: 'Something went wrong handling that — try a slash command instead, or ping an admin.', thread_ts: event.ts });
    }
  });
}
