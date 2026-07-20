import type { SlackCommandMiddlewareArgs, AckFn, RespondFn } from '@slack/bolt';
import { AmbiguousPlantNameError, PlantNotFoundError } from '@/services/plantRegistryService';

/**
 * Splits `/command arg1 rest of text` into the first whitespace-delimited
 * token and the remainder, used by commands like `/watered <plant> [amount]`
 * where the plant name is assumed to be a single token (matching the
 * seed display names, none of which contain spaces in a way that would need
 * quoting for this MVP — see README for the known limitation).
 */
export function splitFirstToken(text: string): { first: string; rest: string } {
  const trimmed = text.trim();
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx === -1) return { first: trimmed, rest: '' };
  return { first: trimmed.slice(0, spaceIdx), rest: trimmed.slice(spaceIdx + 1).trim() };
}

/**
 * Handles the common PlantNotFoundError / AmbiguousPlantNameError cases with a
 * friendly ephemeral response instead of letting either bubble up as an
 * unhandled exception (which would surface a raw error to Slack).
 */
export async function respondToPlantResolutionError(respond: RespondFn, err: unknown): Promise<boolean> {
  if (err instanceof PlantNotFoundError) {
    await respond({ text: `Couldn't find a plant matching that name. Try \`/plants\` to see the full list.`, response_type: 'ephemeral' });
    return true;
  }
  if (err instanceof AmbiguousPlantNameError) {
    await respond({
      text: `That matches more than one plant: ${err.matches.map((m) => m.displayName).join(', ')}. Try a more specific name.`,
      response_type: 'ephemeral',
    });
    return true;
  }
  return false;
}

export type CommandHandlerArgs = SlackCommandMiddlewareArgs & { ack: AckFn<void> };
