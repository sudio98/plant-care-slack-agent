import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/db/client';
import { getEnv } from '@/config/env';
import { recordAuditLog } from '@/services/auditLogService';
import { logger } from '@/logging/logger';

export interface RegisterSeedPhotoInput {
  plantId: string;
  sourceFilePath: string; // absolute path to the photo on disk (Phase 1 seed photos)
  caption?: string;
}

/**
 * Copies a locally-seeded photo (the 9 Phase-1 intake photos) into the app's
 * own storage directory and creates a PlantPhoto row with source="seed" and no
 * slackFileId — these photos didn't come through Slack, so there is nothing to
 * mirror from Slack's expiring file URLs (DESIGN.md Section 5).
 */
export async function registerSeedPhoto(input: RegisterSeedPhotoInput) {
  const env = getEnv();
  await fs.mkdir(env.PHOTO_STORAGE_DIR, { recursive: true });

  const ext = path.extname(input.sourceFilePath) || '.png';
  const localCacheKey = `${input.plantId}-seed${ext}`;
  const destPath = path.join(env.PHOTO_STORAGE_DIR, localCacheKey);
  await fs.copyFile(input.sourceFilePath, destPath);

  return prisma.plantPhoto.create({
    data: {
      plantId: input.plantId,
      localCacheKey,
      source: 'seed',
      caption: input.caption ?? null,
    },
  });
}

export interface RegisterSlackPhotoInput {
  plantId: string;
  slackFileId: string;
  slackFileUrl: string; // Slack's private file URL, requires bot token auth to fetch
  uploadedBySlackId: string;
  source: 'slack_upload' | 'health_case';
  caption?: string;
}

/**
 * Registers a photo uploaded through Slack. Also mirrors the bytes into
 * app-controlled storage immediately (best-effort) so an expired Slack file
 * URL later never strands the reference — Slack file URLs require the bot
 * token to fetch and are not guaranteed to stay valid indefinitely.
 */
export async function registerSlackPhoto(input: RegisterSlackPhotoInput) {
  const env = getEnv();
  let localCacheKey: string | null = null;

  try {
    const response = await fetch(input.slackFileUrl, {
      headers: { Authorization: `Bearer ${env.SLACK_BOT_TOKEN}` },
    });
    if (response.ok) {
      await fs.mkdir(env.PHOTO_STORAGE_DIR, { recursive: true });
      const contentType = response.headers.get('content-type') ?? 'image/png';
      const ext = contentType.includes('jpeg') ? '.jpg' : contentType.includes('webp') ? '.webp' : '.png';
      localCacheKey = `${input.slackFileId}${ext}`;
      const buffer = Buffer.from(await response.arrayBuffer());
      await fs.writeFile(path.join(env.PHOTO_STORAGE_DIR, localCacheKey), buffer);
    } else {
      logger.warn({ status: response.status, slackFileId: input.slackFileId }, 'Failed to mirror Slack photo');
    }
  } catch (err) {
    logger.warn({ err: String(err) }, 'Error mirroring Slack photo to local storage');
  }

  const created = await prisma.plantPhoto.create({
    data: {
      plantId: input.plantId,
      slackFileId: input.slackFileId,
      slackFileUrl: input.slackFileUrl,
      localCacheKey,
      uploadedBy: input.uploadedBySlackId,
      source: input.source,
      caption: input.caption ?? null,
    },
  });

  await recordAuditLog({
    plantId: input.plantId,
    actor: input.uploadedBySlackId,
    action: 'photo_uploaded',
    source: 'slack_command',
    afterValue: { id: created.id, source: created.source },
  });

  return created;
}

export type PhotoBlockElement =
  | { type: 'image'; slack_file: { id: string }; alt_text: string }
  | { type: 'image'; image_url: string; alt_text: string };

/**
 * Resolves the Block Kit image element for a plant's most recent photo, per
 * the source-resolution rule in DESIGN.md Section 3.1: prefer the Slack
 * `slack_file` element when a Slack file ID exists, otherwise fall back to the
 * app's own mirrored-storage URL. Returns null if the plant has no photo yet.
 */
export async function resolvePhotoBlockElement(
  plantId: string,
  displayName: string,
): Promise<PhotoBlockElement | null> {
  const photo = await prisma.plantPhoto.findFirst({
    where: { plantId },
    orderBy: [{ uploadedAt: 'desc' }, { id: 'desc' }],
  });
  if (!photo) return null;

  if (photo.slackFileId) {
    return { type: 'image', slack_file: { id: photo.slackFileId }, alt_text: displayName };
  }
  if (photo.localCacheKey) {
    const env = getEnv();
    return {
      type: 'image',
      image_url: `${env.PHOTO_PUBLIC_BASE_URL}/${photo.localCacheKey}`,
      alt_text: displayName,
    };
  }
  return null;
}
