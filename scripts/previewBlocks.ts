/**
 * Dumps sample Block Kit JSON for each message type, built from realistic
 * fixture data (no DB, no Slack, no Anthropic call needed). Paste any one of
 * these into https://app.slack.com/block-kit-builder to see exactly how it
 * will render before wiring up the real Slack app.
 *
 * Run with: npx tsx scripts/previewBlocks.ts [messageName]
 * (messageName is optional — omit it to print all of them)
 */
import { buildStatusMessageBlocks } from '@/slack/blockKit/statusMessage';
import { buildWateringConfirmationBlocks } from '@/slack/blockKit/wateringConfirmation';
import { buildHealthAssessmentBlocks, buildFollowUpPromptBlocks } from '@/slack/blockKit/healthMessages';
import { buildPlantsListBlocks, type PlantListRow } from '@/slack/blockKit/plantsListMessage';
import type { Plant } from '@prisma/client';
import type { PlantStatusResult } from '@/domain/types';
import type { HealthAssessmentResult } from '@/schemas/healthAssessment';

const SAMPLE_PHOTO = {
  type: 'image' as const,
  image_url: 'https://picsum.photos/seed/tropic-snow/200/200',
  alt_text: 'Tropic Snow',
};

const SAMPLE_STATUS_RESULT: PlantStatusResult = {
  plantId: 'P01',
  status: 'CHECK_SOIL',
  priority: 'MEDIUM',
  daysSinceWatering: 7,
  wateringWindowStart: '2026-07-19',
  wateringWindowEnd: '2026-07-19',
  estimatedNextCheckDate: null,
  recommendedWaterAmount: null,
  soilCheckDepth: 'Insert a finger or wooden stick 3–5 cm into the soil',
  requiredSoilCondition: 'The upper soil is dry',
  reasons: ['Soil-check window reached with no recent soil observation on file'],
  warnings: [],
  missingInformation: [],
  confidence: 'HIGH',
  notificationRequired: true,
  notificationType: 'SOIL_CHECK',
  duplicateKey: 'P01:SOIL_CHECK:v1',
  followUpDate: null,
};

const samples: Record<string, unknown> = {
  soilCheck: buildStatusMessageBlocks({
    plantId: 'P01',
    displayName: 'Tropic Snow',
    location: 'Above the shoe case',
    result: SAMPLE_STATUS_RESULT,
    explanation: 'This plant has reached its estimated soil-check window.',
    photo: SAMPLE_PHOTO,
  }),

  wateringConfirmation: buildWateringConfirmationBlocks({
    displayName: 'Tropic Snow',
    amountMl: 400,
    amountApprox: null,
    wateredUntilDrainage: false,
    recordedByDisplayName: 'Yeonsu',
    recordedAt: new Date('2026-07-19T19:03:00Z'),
    nextEstimatedCheckDate: '2026-08-02',
    waterLeftInSaucer: false,
  }),

  healthAssessment: buildHealthAssessmentBlocks({
    plantId: 'P05',
    displayName: 'Massangeana',
    usedFallback: false,
    photo: { type: 'image', image_url: 'https://picsum.photos/seed/massangeana/200/200', alt_text: 'Massangeana' },
    assessment: {
      plantId: 'P05',
      severity: 'MODERATE',
      summary:
        "A few leaf tips show browning and curling. This is consistent with dry air or heater proximity, but soil/watering history should be checked before assuming a cause.",
      visibleSymptoms: ['Brown, curling leaf tips on lower leaves'],
      possibleCauses: [
        { cause: 'Low humidity / heater proximity', likelihood: 'MEDIUM', supportingEvidence: ['Positioned next to a window and heater'], contradictingEvidence: [] },
      ],
      questions: ['Is the soil dry, slightly damp, damp, or wet right now?', 'Is this plant getting direct heater airflow at any point in the day?'],
      immediateActions: ['Check current soil moisture before doing anything else.', 'Increase humidity slightly if air is very dry.'],
      avoidActions: ["Don't fertilize until a clear cause is identified.", "Don't reposition or repot as a first response."],
      warningSigns: ['Soft or collapsing main stem', 'Rapid decline across most of the plant'],
      followUpDate: '2026-07-26',
      confidence: 'MEDIUM',
      professionalHelpRecommended: false,
      professionalHelpReason: null,
    } satisfies HealthAssessmentResult,
  }),

  followUpPrompt: buildFollowUpPromptBlocks('P05', 'Massangeana'),

  plantsList: buildPlantsListBlocks(
    [
      { id: 'P01', displayName: 'Tropic Snow', location: 'Above the shoe case', currentStatus: 'CHECK_SOIL' },
      { id: 'P02', displayName: 'Variegated Jade', location: 'Cabinet below the photo board', currentStatus: 'NO_ACTION' },
      { id: 'P09', displayName: 'ZZ Plant', location: 'Next to the bean bag', currentStatus: null },
    ].map(
      (p): PlantListRow => ({
        plant: p as unknown as Plant,
        photo: { type: 'image', image_url: `https://picsum.photos/seed/${p.id}/200/200`, alt_text: p.displayName },
      }),
    ),
  ),
};

const requested = process.argv[2];
if (requested) {
  if (!(requested in samples)) {
    console.error(`Unknown sample "${requested}". Options: ${Object.keys(samples).join(', ')}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ blocks: samples[requested] }, null, 2));
} else {
  for (const [name, blocks] of Object.entries(samples)) {
    console.log(`\n===== ${name} =====`);
    console.log(JSON.stringify({ blocks }, null, 2));
  }
}
