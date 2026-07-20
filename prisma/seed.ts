/**
 * Seeds the database from the Phase 1 plant registry (data/registry.json) and
 * the 9 intake photos at the repo root. Run via `npm run prisma:seed`.
 *
 * This is the ONLY place that is allowed to bulk-create Plant/PlantIdentification
 * rows from the Phase 1 JSON — everything else in the app reads from the DB,
 * never from data/registry.json directly, so the DB is the single source of
 * truth once seeding has run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '@/db/client';
import { registerSeedPhoto } from '@/services/photoStorageService';
import { setAppSetting } from '@/config/settings';

const REPO_ROOT = path.join(__dirname, '..');
const REGISTRY_PATH = path.join(REPO_ROOT, 'data', 'registry.json');

interface RegistryPlant {
  plant_id: string;
  display_name: string;
  identification: {
    common_name: string;
    proposed_scientific_name: string;
    proposed_cultivar: string | null;
    confidence: string;
    alternative_identifications: string[];
  };
  location: string;
  category: string;
  care_profile: {
    initial_soil_check_window_days: { min: number; max: number };
    soil_check_method: string;
    water_only_if: string;
    special_warning: string | null;
  };
  health_observations: { date: string; source: string; observation: string; severity: string }[];
  photo_references: string[];
  seasonal_adjustment: { mode: string; notes: string };
}

interface RegistryFile {
  global_settings: {
    office_timezone: string;
    notification_preferences: { preferred_hours: string; weekend_notifications_allowed: boolean };
  };
  plants: RegistryPlant[];
}

/**
 * Derived from the literal text of each plant's special_warning — only the
 * three plants whose warning explicitly says "overwatering" are flagged, per
 * the "never invent data not given to you" principle applied to seed data too.
 */
function deriveOverwateringRisk(specialWarning: string | null): boolean {
  return specialWarning != null && /overwatering/i.test(specialWarning);
}

async function main() {
  const registry: RegistryFile = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf-8'));

  await setAppSetting('officeTimezone', registry.global_settings.office_timezone);
  const [hourStr] = registry.global_settings.notification_preferences.preferred_hours.split(':');
  await setAppSetting('notificationHour', Number(hourStr));
  await setAppSetting(
    'weekendNotificationsAllowed',
    registry.global_settings.notification_preferences.weekend_notifications_allowed,
  );

  for (const p of registry.plants) {
    console.log(`Seeding ${p.plant_id} — ${p.display_name}`);

    await prisma.plant.upsert({
      where: { id: p.plant_id },
      create: {
        id: p.plant_id,
        displayName: p.display_name,
        category: p.category,
        location: p.location,
        soilCheckWindowMinDays: p.care_profile.initial_soil_check_window_days.min,
        soilCheckWindowMaxDays: p.care_profile.initial_soil_check_window_days.max,
        soilCheckDepth: p.care_profile.soil_check_method,
        waterOnlyIfCondition: p.care_profile.water_only_if,
        specialWarning: p.care_profile.special_warning,
        overwateringRisk: deriveOverwateringRisk(p.care_profile.special_warning),
        seasonalAdjustmentMode: 'standard',
        seasonalAdjustmentNotes: p.seasonal_adjustment.notes,
      },
      update: {
        displayName: p.display_name,
        category: p.category,
        location: p.location,
        soilCheckWindowMinDays: p.care_profile.initial_soil_check_window_days.min,
        soilCheckWindowMaxDays: p.care_profile.initial_soil_check_window_days.max,
        soilCheckDepth: p.care_profile.soil_check_method,
        waterOnlyIfCondition: p.care_profile.water_only_if,
        specialWarning: p.care_profile.special_warning,
        overwateringRisk: deriveOverwateringRisk(p.care_profile.special_warning),
        seasonalAdjustmentNotes: p.seasonal_adjustment.notes,
      },
    });

    await prisma.plantIdentification.upsert({
      where: { plantId: p.plant_id },
      create: {
        plantId: p.plant_id,
        proposedCommonName: p.identification.common_name,
        proposedScientificName: p.identification.proposed_scientific_name,
        proposedCultivar: p.identification.proposed_cultivar,
        identificationConfidence: p.identification.confidence,
        alternativeIdentifications: JSON.stringify(p.identification.alternative_identifications),
        userConfirmed: false,
      },
      update: {
        proposedCommonName: p.identification.common_name,
        proposedScientificName: p.identification.proposed_scientific_name,
        proposedCultivar: p.identification.proposed_cultivar,
        identificationConfidence: p.identification.confidence,
        alternativeIdentifications: JSON.stringify(p.identification.alternative_identifications),
      },
    });

    for (const obs of p.health_observations) {
      const existing = await prisma.healthObservation.findFirst({
        where: { plantId: p.plant_id, observation: obs.observation },
      });
      if (existing) continue;
      await prisma.healthObservation.create({
        data: {
          plantId: p.plant_id,
          observation: obs.observation,
          severity: obs.severity,
          source: obs.source,
          observedAt: new Date(obs.date),
        },
      });
    }

    const existingPhoto = await prisma.plantPhoto.findFirst({ where: { plantId: p.plant_id, source: 'seed' } });
    if (!existingPhoto) {
      const photoFile = p.photo_references[0];
      if (photoFile) {
        const sourceFilePath = path.join(REPO_ROOT, photoFile);
        if (fs.existsSync(sourceFilePath)) {
          await registerSeedPhoto({ plantId: p.plant_id, sourceFilePath });
        } else {
          console.warn(`Seed photo not found at ${sourceFilePath}, skipping photo registration for ${p.plant_id}`);
        }
      }
    }
  }

  console.log(`Seed complete: ${registry.plants.length} plants.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
