import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = path.resolve(__dirname, '..', '..', '.env');
const SERVER_ENV_PATH = path.resolve(__dirname, '..', '.env');

/**
 * Loads environment variables from `.env` (workspace root or server/) locally
 * without overwriting already-exported or Vercel-injected environment variables.
 */
export function loadEnvironment(): void {
  if (process.env.VERCEL) return;
  const candidates = [ROOT_ENV_PATH, SERVER_ENV_PATH];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

export function getAllowedOrigins(): string[] {
  const configured = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const vercelOrigins = [
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '',
    process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : '',
  ].filter(Boolean);

  const defaults =
    configured.length > 0
      ? configured
      : ['http://localhost:5173', 'http://localhost:4000'];

  return Array.from(new Set([...defaults, ...vercelOrigins]));
}

loadEnvironment();
