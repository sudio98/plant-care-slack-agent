import { PrismaClient } from '@prisma/client';

// A single shared PrismaClient instance. Reused across hot reloads in dev
// (tsx watch) to avoid exhausting SQLite/Postgres connections.
declare global {
  // eslint-disable-next-line no-var
  var __plantCarePrisma: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  global.__plantCarePrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  global.__plantCarePrisma = prisma;
}
