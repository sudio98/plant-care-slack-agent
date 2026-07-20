import type { KnownBlock } from '@slack/types';
import type { Plant, PlantIdentification, PotProfile } from '@prisma/client';
import { sectionWithThumbnail } from '@/slack/blockKit/shared';
import type { PlantStatusResult } from '@/domain/types';
import type { PhotoBlockElement } from '@/services/photoStorageService';

export interface BuildPlantProfileInput {
  plant: Plant;
  identification: PlantIdentification | null;
  potProfile: PotProfile | null;
  status: PlantStatusResult;
  photo: PhotoBlockElement | null;
}

export function buildPlantProfileBlocks(input: BuildPlantProfileInput): KnownBlock[] {
  const { plant, identification, potProfile, status } = input;
  const blocks: KnownBlock[] = [];

  const idLine = identification?.userConfirmed
    ? `*${identification.confirmedScientificName ?? identification.proposedScientificName}*${identification.confirmedCultivar ? ` ${identification.confirmedCultivar}` : ''} _(confirmed)_`
    : `*${identification?.proposedScientificName ?? 'Unidentified'}*${identification?.proposedCultivar ? ` ${identification.proposedCultivar}` : ''} _(proposed, ${identification?.identificationConfidence ?? 'unknown'} confidence — not yet confirmed)_`;

  blocks.push(
    sectionWithThumbnail(`🪴 *${plant.displayName}*\n${idLine}\n📍 ${plant.location} · ${plant.category}`, input.photo),
  );

  const potLines = potProfile
    ? [
        potProfile.diameterCm != null ? `Pot diameter: ${potProfile.diameterCm}cm` : 'Pot diameter: unknown',
        potProfile.hasDrainageHole == null
          ? 'Drainage hole: unknown'
          : `Drainage hole: ${potProfile.hasDrainageHole ? 'yes' : 'no'}`,
        potProfile.hiddenNurseryPot == null
          ? 'Hidden nursery pot: unknown'
          : `Hidden nursery pot: ${potProfile.hiddenNurseryPot ? 'yes' : 'no'}`,
      ]
    : ['Pot details: not yet recorded'];

  blocks.push({
    type: 'section',
    text: { type: 'mrkdwn', text: potLines.join('\n') },
  });

  const statusLines = [
    `*Current status:* ${status.status} (${status.priority} priority, ${status.confidence} confidence)`,
    status.daysSinceWatering != null ? `Days since watering: ${status.daysSinceWatering}` : 'No watering on file',
    status.estimatedNextCheckDate ? `Estimated next check: ${status.estimatedNextCheckDate}` : null,
    status.followUpDate ? `Follow-up date: ${status.followUpDate}` : null,
  ].filter((l): l is string => l !== null);

  blocks.push({ type: 'section', text: { type: 'mrkdwn', text: statusLines.join('\n') } });

  if (plant.specialWarning) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `⚠️ ${plant.specialWarning}` }] });
  }

  return blocks;
}
