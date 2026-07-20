import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Runs once before the whole test suite: creates a fresh SQLite test database
 * and pushes the Prisma schema to it, so integration-style tests (notification
 * dedup, watering/soil/health services) run against a real DB rather than
 * mocks — see the "don't mock the database" caution in DESIGN.md's testing
 * philosophy (spec Section 19).
 */
export default async function globalSetup() {
  const tmpDir = path.join(__dirname, 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'photos'), { recursive: true });

  const dbPath = path.join(tmpDir, 'test.db');
  if (fs.existsSync(dbPath)) fs.rmSync(dbPath);

  const databaseUrl = `file:${dbPath}`;
  execSync('npx prisma db push --skip-generate --accept-data-loss', {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });
}
