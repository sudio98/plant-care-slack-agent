import type { WebClient } from '@slack/web-api';
import type { BlockAction, ButtonAction } from '@slack/bolt';
import type { KnownBlock } from '@slack/types';

/**
 * Replies in the thread of the message a button lives on, falling back to a
 * new channel message if the button was clicked somewhere without a message
 * context (e.g. an App Home surface, not used in this MVP but handled safely).
 */
export async function replyInThread(
  client: WebClient,
  body: BlockAction,
  blocks: KnownBlock[],
  text: string,
): Promise<void> {
  const channelId = body.channel?.id;
  const threadTs = body.message?.ts;
  if (!channelId) return;
  await client.chat.postMessage({
    channel: channelId,
    thread_ts: threadTs,
    blocks,
    text,
  });
}

/** Extracts the plantId carried in a button's `value` field (set at message-build time). */
export function getPlantIdFromAction(action: ButtonAction): string {
  return action.value ?? '';
}
