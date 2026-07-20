import { prisma } from '@/db/client';
import type { Plant } from '@prisma/client';

export interface PlantTextResolution {
  matches: Plant[];
}

/**
 * Finds which registered plant(s) a free-text mention is talking about, by
 * checking the message for each active plant's display name, location, or
 * category as a case-insensitive substring. This is deliberately simple
 * (no LLM) — routing to the right plant is not a place where probabilistic
 * matching should silently pick the wrong pot.
 */
export async function resolvePlantsFromText(text: string): Promise<PlantTextResolution> {
  const lower = text.toLowerCase();
  const plants = await prisma.plant.findMany({ where: { isActive: true } });

  const byName = plants.filter((p) => lower.includes(p.displayName.toLowerCase()));
  if (byName.length > 0) return { matches: byName };

  const byLocation = plants.filter((p) => p.location !== 'UNKNOWN' && lower.includes(p.location.toLowerCase()));
  if (byLocation.length > 0) return { matches: byLocation };

  const byCategory = plants.filter((p) => lower.includes(p.category.toLowerCase().split(' ')[0] ?? '__none__'));
  return { matches: byCategory };
}

export type MentionIntent = 'watered' | 'status_query' | 'health_concern' | 'photo_association' | 'unknown';

const HEALTH_KEYWORDS = [
  'yellow',
  'brown',
  'wilt',
  'droop',
  'dying',
  'sick',
  'unhealthy',
  'spots',
  'mushy',
  'soft stem',
  'pest',
  'bug',
  'wrong',
  'crispy',
  'curling',
];
const WATERED_KEYWORDS = ['watered', 'gave it water', 'poured water', 'i water'];
const STATUS_QUERY_KEYWORDS = ['ready for water', 'need water', 'should i water', 'is it dry', 'need to water'];
const PHOTO_KEYWORDS = ['photo of', 'picture of', 'here is a photo', 'new photo'];

export function classifyMentionIntent(text: string): MentionIntent {
  const lower = text.toLowerCase();
  if (PHOTO_KEYWORDS.some((k) => lower.includes(k))) return 'photo_association';
  if (WATERED_KEYWORDS.some((k) => lower.includes(k))) return 'watered';
  if (HEALTH_KEYWORDS.some((k) => lower.includes(k))) return 'health_concern';
  if (STATUS_QUERY_KEYWORDS.some((k) => lower.includes(k))) return 'status_query';
  return 'unknown';
}
