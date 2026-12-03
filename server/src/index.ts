import './env.js';
import { BACKUPS_DIR, createDatabase, runAutoBackup } from './db.js';
import { getOrCreateSessionSecret } from './auth.js';
import { seedDatabaseIfEmpty } from './seed.js';
import { syncMasterExcelFile } from './export.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 4000);

async function bootstrap() {
  const db = await createDatabase();
  const seeded = await seedDatabaseIfEmpty(db);
  const excelSync = await syncMasterExcelFile(db);
  const secret = getOrCreateSessionSecret();
  const app = createApp(db, secret);

  const server = app.listen(PORT, () => {
    console.log(
      `[HITK Cricket Tracker] API listening on http://localhost:${PORT} (${seeded ? 'initial HITK Cricket data seeded, ' : ''}engine=${db.isRemote ? 'turso-libsql' : 'libsql-local'}${excelSync ? `, Excel synced: ${excelSync.filename}` : ''})`
    );
    void runAutoBackup(db, BACKUPS_DIR).catch(() => undefined);
  });

  const shutdown = () => {
    server.close(() => {
      db.client.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
