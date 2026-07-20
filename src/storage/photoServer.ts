import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getEnv } from '@/config/env';
import { logger } from '@/logging/logger';

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/**
 * Minimal static file server for PHOTO_STORAGE_DIR, mounted at /photos/*.
 * Exists so the `image_url` Block Kit element (used for the seed photos,
 * which have no Slack file ID — see DESIGN.md Section 3.1) has something to
 * fetch. In production this should sit behind the app's real HTTPS domain;
 * for local dev, Slack can only reach it through a tunnel (ngrok etc.) — see
 * README for the known local-only limitation.
 */
export function startPhotoServer(): { server: http.Server; stop: () => void } {
  const env = getEnv();

  const server = http.createServer((req, res) => {
    if (!req.url?.startsWith('/photos/')) {
      res.writeHead(404).end('Not found');
      return;
    }
    const filename = path.basename(decodeURIComponent(req.url.slice('/photos/'.length)));
    const filePath = path.join(env.PHOTO_STORAGE_DIR, filename);

    fs.readFile(filePath)
      .then((data) => {
        const ext = path.extname(filename).toLowerCase();
        res.writeHead(200, { 'Content-Type': EXT_TO_CONTENT_TYPE[ext] ?? 'application/octet-stream' });
        res.end(data);
      })
      .catch(() => {
        res.writeHead(404).end('Not found');
      });
  });

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'Photo server listening');
  });

  return { server, stop: () => server.close() };
}
