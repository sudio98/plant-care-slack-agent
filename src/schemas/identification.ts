import { z } from 'zod';

export const identificationConfidenceSchema = z.enum([
  'HIGH',
  'MEDIUM_HIGH',
  'MEDIUM',
  'MEDIUM_LOW',
  'LOW',
]);

/**
 * Schema for the LLM's photo-based identification draft. Requiring this shape
 * (rather than free text) is what makes "never present uncertain identification
 * as confirmed fact" enforceable in code: the app only ever writes these fields
 * into PlantIdentification.proposed*, never into confirmed* (DESIGN.md Section 5).
 */
export const photoIdentificationSchema = z.object({
  proposedCommonName: z.string().min(1),
  proposedScientificName: z.string().min(1),
  proposedCultivar: z.string().nullable(),
  category: z.enum([
    'Tropical foliage',
    'Tropical vine',
    'Succulent',
    'Cactus',
    'Drought-tolerant rhizomatous plant',
    'UNKNOWN',
  ]),
  identificationConfidence: identificationConfidenceSchema,
  alternativeIdentifications: z.array(z.string()).max(5),
  visibleHealthObservations: z.array(z.string()).max(10),
  visibleWarningSigns: z.array(z.string()).max(10),
  cannotDetermineFromImage: z.array(z.string()).max(10),
  recommendedConfirmationQuestions: z.array(z.string()).max(6),
});

export type PhotoIdentificationResult = z.infer<typeof photoIdentificationSchema>;
