import {
  createClient,
  type Client,
  type InValue,
  type Transaction,
} from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const MASTER_EXCEL_FILENAME = 'HITK_Cricket_Attendance_Master.xlsx';
export const MASTER_EXCEL_PATH = path.join(EXPORTS_DIR, MASTER_EXCEL_FILENAME);
export const DEFAULT_DB_PATH = path.join(DATA_DIR, 'hitk_attendance.db');

export type AttendanceStatus = 'Present' | 'Absent' | 'Excused';
export type SqlExecutor = Client | Transaction;

export interface DatabaseContext {
  client: Client;
  isMemory: boolean;
  isRemote: boolean;
  isServerless: boolean;
  url: string;
}

export interface AdminRecord {
  id: number;
  name: string;
  role: string;
  pin_hash: string;
  created_at: string;
}

export interface PlayerRecord {
  id: number;
  roll_number: string;
  name: string;
  position_role: string;
  department: string;
  year: string;
  team_wing: string;
  is_archived: number;
  deleted_at: string | null;
  created_at: string;
}

export interface AttendanceLogRecord {
  id: number;
  player_id: number;
  date: string;
  status: AttendanceStatus;
  marked_by_admin_id: number;
  notes: string | null;
  updated_at: string;
}

export interface SessionMetaRecord {
  date: string;
  title: string;
  session_type: string;
  venue: string;
  notes: string | null;
  updated_by_admin_id: number;
  updated_at: string;
}

export async function queryAll<T>(
  executor: SqlExecutor,
  sql: string,
  args: InValue[] = []
): Promise<T[]> {
  const result = await executor.execute({ sql, args });
  return result.rows as unknown as T[];
}

export async function queryOne<T>(
  executor: SqlExecutor,
  sql: string,
  args: InValue[] = []
): Promise<T | null> {
  const rows = await queryAll<T>(executor, sql, args);
  return rows[0] ?? null;
}

export async function execWrite(
  executor: SqlExecutor,
  sql: string,
  args: InValue[] = []
): Promise<{ rowsAffected: number; lastInsertRowid: number }> {
  const result = await executor.execute({ sql, args });
  return {
    rowsAffected: result.rowsAffected,
    lastInsertRowid:
      result.lastInsertRowid !== undefined ? Number(result.lastInsertRowid) : 0,
  };
}

export async function runTransaction<T>(
  db: DatabaseContext,
  fn: (tx: Transaction) => Promise<T>
): Promise<T> {
  const tx = await db.client.transaction('write');
  try {
    const outcome = await fn(tx);
    await tx.commit();
    return outcome;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // ignore rollback error after failed write
    }
    throw err;
  } finally {
    tx.close();
  }
}

/**
 * Creates a libSQL database client targeting either Turso Cloud (via TURSO_DATABASE_URL)
 * or a local SQLite file / in-memory store.
 */
export async function createDatabase(
  overrideUrlOrPath?: string
): Promise<DatabaseContext> {
  const isServerless = Boolean(process.env.VERCEL);
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();

  let url: string;
  let isMemory = false;
  let isRemote = false;

  if (overrideUrlOrPath === ':memory:') {
    url = ':memory:';
    isMemory = true;
  } else if (overrideUrlOrPath) {
    if (
      overrideUrlOrPath.startsWith('libsql://') ||
      overrideUrlOrPath.startsWith('https://') ||
      overrideUrlOrPath.startsWith('http://')
    ) {
      url = overrideUrlOrPath;
      isRemote = true;
    } else if (overrideUrlOrPath.startsWith('file:')) {
      url = overrideUrlOrPath;
    } else {
      fs.mkdirSync(path.dirname(overrideUrlOrPath), { recursive: true });
      url = `file:${overrideUrlOrPath}`;
    }
  } else if (tursoUrl) {
    url = tursoUrl;
    isRemote =
      tursoUrl.startsWith('libsql://') ||
      tursoUrl.startsWith('https://') ||
      tursoUrl.startsWith('http://');
  } else {
    if (isServerless) {
      throw new Error(
        'TURSO_DATABASE_URL is required when running on Vercel serverless.'
      );
    }
    const dbPath = process.env.DB_PATH?.trim() || DEFAULT_DB_PATH;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    url = `file:${dbPath}`;
  }

  const client = createClient({
    url,
    authToken: isRemote ? tursoToken : undefined,
  });

  const ctx: DatabaseContext = {
    client,
    isMemory,
    isRemote,
    isServerless,
    url,
  };

  await initializeSchema(ctx);
  return ctx;
}

/**
 * Initializes schema tables, strict foreign keys, check constraints, and indexes.
 */
export async function initializeSchema(db: DatabaseContext): Promise<void> {
  await db.client.execute('PRAGMA foreign_keys = ON');
  if (!db.isRemote && !db.isMemory) {
    await db.client.execute('PRAGMA journal_mode = WAL');
    await db.client.execute('PRAGMA busy_timeout = 5000');
  }

  const statements = [
    `CREATE TABLE IF NOT EXISTS Admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      pin_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS Players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      roll_number TEXT NOT NULL,
      name TEXT NOT NULL,
      position_role TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'CSE',
      year TEXT NOT NULL DEFAULT 'Senior',
      team_wing TEXT NOT NULL DEFAULT 'Senior Squad',
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_players_active_roll
      ON Players(roll_number)
      WHERE deleted_at IS NULL`,
    `CREATE INDEX IF NOT EXISTS idx_players_status
      ON Players(is_archived, deleted_at, team_wing)`,
    `CREATE TABLE IF NOT EXISTS AttendanceLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id INTEGER NOT NULL,
      date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      status TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Excused')),
      marked_by_admin_id INTEGER NOT NULL,
      notes TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (player_id) REFERENCES Players(id) ON DELETE RESTRICT,
      FOREIGN KEY (marked_by_admin_id) REFERENCES Admins(id) ON DELETE RESTRICT,
      UNIQUE (player_id, date)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_attendance_date
      ON AttendanceLogs(date)`,
    `CREATE INDEX IF NOT EXISTS idx_attendance_player_date
      ON AttendanceLogs(player_id, date)`,
    `CREATE TABLE IF NOT EXISTS Sessions (
      date TEXT PRIMARY KEY CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      title TEXT NOT NULL,
      session_type TEXT NOT NULL DEFAULT 'Net Practice',
      venue TEXT NOT NULL DEFAULT 'HITK Main Cricket Ground',
      notes TEXT DEFAULT NULL,
      updated_by_admin_id INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (updated_by_admin_id) REFERENCES Admins(id) ON DELETE RESTRICT
    )`,
  ];

  for (const sql of statements) {
    await db.client.execute(sql);
  }
}

let backupInProgress = false;

/**
 * Creates a rolling snapshot of the local SQLite database file (local mode only).
 * Remote Turso databases provide managed cloud backups automatically.
 */
export async function runAutoBackup(
  db: DatabaseContext,
  backupDir: string = BACKUPS_DIR
): Promise<string | null> {
  if (db.isMemory || db.isRemote || db.isServerless || backupInProgress) {
    return null;
  }

  const localPath = db.url.startsWith('file:') ? db.url.slice('file:'.length) : null;
  if (!localPath || !fs.existsSync(localPath)) {
    return null;
  }

  backupInProgress = true;
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    // Flush WAL changes before snapshot copy
    await db.client.execute('PRAGMA wal_checkpoint(PASSIVE)');

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(backupDir, `hitk_attendance_${stamp}.db`);
    const temp = `${target}.tmp`;
    fs.copyFileSync(localPath, temp);
    fs.renameSync(temp, target);

    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith('hitk_attendance_') && f.endsWith('.db'))
      .sort()
      .reverse();

    for (const stale of files.slice(10)) {
      fs.rmSync(path.join(backupDir, stale), { force: true });
    }

    return target;
  } finally {
    backupInProgress = false;
  }
}

export function listBackups(backupDir: string = BACKUPS_DIR): Array<{
  filename: string;
  sizeBytes: number;
  createdAt: string;
}> {
  if (!fs.existsSync(backupDir)) {
    return [];
  }
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('hitk_attendance_') && f.endsWith('.db'))
    .sort()
    .reverse()
    .map((filename) => {
      const stat = fs.statSync(path.join(backupDir, filename));
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    });
}
