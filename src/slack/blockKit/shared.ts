import type { SectionBlock } from '@slack/types';
import type { PhotoBlockElement } from '@/services/photoStorageService';

/**
 * Builds a section block with the plant's photo as a small thumbnail
 * accessory (image beside the text), rather than a full-width image block
 * above the message — matches the compact card style used across /plants,
 * status notifications, health messages, and plant profiles.
 */
export function sectionWithThumbnail(text: string, photo: PhotoBlockElement | null): SectionBlock {
  const section: SectionBlock = {
    type: 'section',
    text: { type: 'mrkdwn', text },
  };
  if (photo) {
    section.accessory = photo as unknown as SectionBlock['accessory'];
  }
  return section;
}
