import type { IncomingMessage, ServerResponse } from 'node:http';
import './env.js';
import { createDatabase } from './db.js';
import { getOrCreateSessionSecret } from './auth.js';
import { seedDatabaseIfEmpty } from './seed.js';
import { createApp } from './app.js';

let appPromise: Promise<ReturnType<typeof createApp>> | null = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const db = await createDatabase();
      await seedDatabaseIfEmpty(db);
      const secret = getOrCreateSessionSecret();
      return createApp(db, secret);
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function vercelHandler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const app = await getApp();
  app(req as never, res as never);
}
