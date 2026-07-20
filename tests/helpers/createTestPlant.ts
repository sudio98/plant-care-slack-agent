import { prisma } from '@/db/client';

let counter = 0;

export async function createTestPlant(overrides: Partial<Parameters<typeof prisma.plant.create>[0]['data']> = {}) {
  counter += 1;
  const id = `TEST_P${Date.now()}_${counter}`;
  const plant = await prisma.plant.create({
    data: {
      id,
      displayName: `Test Plant ${counter}`,
      category: 'Tropical foliage',
      location: 'Test Location',
      soilCheckWindowMinDays: 7,
      soilCheckWindowMaxDays: 7,
      soilCheckDepth: 'Check the upper soil',
      waterOnlyIfCondition: 'The upper soil is dry',
      specialWarning: null,
      overwateringRisk: false,
      seasonalAdjustmentMode: 'standard',
      identification: {
        create: {
          proposedCommonName: `Test Plant ${counter}`,
          proposedScientificName: 'Testus plantus',
          proposedCultivar: null,
          identificationConfidence: 'HIGH',
          alternativeIdentifications: '[]',
          userConfirmed: false,
        },
      },
      ...overrides,
    },
  });
  return plant;
}
