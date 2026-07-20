import type { KnownBlock } from '@slack/types';
import type { Plant } from '@prisma/client';
import { sectionWithThumbnail } from '@/slack/blockKit/shared';
import type { PhotoBlockElement } from '@/services/photoStorageService';

const STATUS_EMOJI: Record<string, string> = {
  NO_ACTION: '🟢',
  CHECK_SOIL: '🟡',
  WATER_IF_DRY: '🟡',
  WATER_NOW_CONFIRMED: '🟡',
  WATER_SOON: '🟠',
  DO_NOT_WATER: '🟢',
  SOIL_STILL_WET: '🟠',
  POSSIBLE_OVERWATERING: '🔴',
  POSSIBLE_UNDERWATERING: '🟠',
  HEALTH_INSPECTION_REQUIRED: '🔴',
  MANUAL_REVIEW: '🔴',
  INSUFFICIENT_DATA: '⚪️',
};

export interface PlantListRow {
  plant: Plant;
  photo: PhotoBlockElement | null;
}

/**
 * Renders /plants as one thumbnail card per plant (photo beside its status
 * line, divider between rows) rather than one merged text block — this is a
 * pull the user asked for, not a push, so it's explicitly NOT the forbidden
 * daily summary (spec Section 2).
 */
export function buildPlantsListBlocks(rows: PlantListRow[]): KnownBlock[] {
  const blocks: KnownBlock[] = [
    { type: 'section', text: { type: 'mrkdwn', text: `*Office plants (${rows.length})*` } },
  ];

  rows.forEach(({ plant, photo }, index) => {
    const emoji = STATUS_EMOJI[plant.currentStatus ?? 'INSUFFICIENT_DATA'] ?? '⚪️';
    const status = plant.currentStatus ?? 'not yet evaluated';
    blocks.push(sectionWithThumbnail(`${emoji} *${plant.displayName}*\n${status} · _${plant.location}_`, photo));
    if (index < rows.length - 1) {
      blocks.push({ type: 'divider' });
    }
  });

  if (rows.length === 0) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: 'No active plants registered.' } });
  }

  blocks.push({
    type: 'context',
    elements: [{ type: 'mrkdwn', text: 'Use `/plant <name>` for details on any plant.' }],
  });

  return blocks;
}
