import { describe, it, expect } from 'vitest';
import {
  findPlantByNameOrId,
  confirmPlantIdentification,
  AmbiguousPlantNameError,
  PlantNotFoundError,
} from '@/services/plantRegistryService';
import { prisma } from '@/db/client';
import { createTestPlant } from './helpers/createTestPlant';

describe('findPlantByNameOrId', () => {
  it('finds a plant by exact display name', async () => {
    const plant = await createTestPlant({ displayName: 'Uniquely Named Plant' });
    const found = await findPlantByNameOrId('Uniquely Named Plant');
    expect(found.id).toBe(plant.id);
  });

  it('throws PlantNotFoundError for an unmatched name', async () => {
    await expect(findPlantByNameOrId('Definitely Not A Real Plant XYZ')).rejects.toBeInstanceOf(PlantNotFoundError);
  });

  it('throws AmbiguousPlantNameError when a partial name matches multiple plants', async () => {
    await createTestPlant({ displayName: 'Shared Prefix Alpha' });
    await createTestPlant({ displayName: 'Shared Prefix Beta' });
    await expect(findPlantByNameOrId('Shared Prefix')).rejects.toBeInstanceOf(AmbiguousPlantNameError);
  });
});

// Case 28: the plant identification is corrected by an administrator
describe('confirmPlantIdentification', () => {
  it('sets userConfirmed=true only via this explicit admin path, preserving the original proposal', async () => {
    const plant = await createTestPlant();
    const before = await prisma.plantIdentification.findUniqueOrThrow({ where: { plantId: plant.id } });
    expect(before.userConfirmed).toBe(false);

    const updated = await confirmPlantIdentification(plant.id, 'U_ADMIN', {
      confirmedScientificName: 'Corrected scientificus',
      confirmedCultivar: "'Corrected'",
    });

    expect(updated.userConfirmed).toBe(true);
    expect(updated.confirmedBy).toBe('U_ADMIN');
    expect(updated.confirmedScientificName).toBe('Corrected scientificus');
    // Original proposal must survive the correction, not be overwritten.
    expect(updated.proposedScientificName).toBe(before.proposedScientificName);

    const audit = await prisma.auditLog.findFirst({ where: { plantId: plant.id, action: 'identification_corrected' } });
    expect(audit).not.toBeNull();
  });
});
