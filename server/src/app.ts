import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  BACKUPS_DIR,
  execWrite,
  listBackups,
  queryAll,
  queryOne,
  runAutoBackup,
  runTransaction,
  type AdminRecord,
  type AttendanceStatus,
  type DatabaseContext,
  type PlayerRecord,
  type SessionMetaRecord,
} from './db.js';
import {
  createLoginAttemptTracker,
  createRequireAdmin,
  hashPin,
  signAdminToken,
  verifyAdminToken,
  verifyPin,
  type AdminRequest,
} from './auth.js';
import { getAllowedOrigins } from './env.js';
import { getAllPlayerStatsMap, getPlayerHeatmapLogs } from './stats.js';
import {
  buildAttendanceWorkbookBuffer,
  getMasterExcelInfo,
  syncMasterExcelFile,
} from './export.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const asyncHandler =
  (fn: (req: AdminRequest, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req as AdminRequest, res, next)).catch(next);
  };

const loginSchema = z.object({
  adminId: z.number().int().positive(),
  pin: z.string().min(4).max(32),
});

const changePinSchema = z.object({
  currentPin: z.string().min(4).max(32),
  newPin: z.string().min(4).max(32),
});

const createPlayerSchema = z.object({
  roll_number: z.string().trim().min(3, 'Roll number must be at least 3 characters').max(32),
  name: z.string().trim().min(2, 'Player name is required').max(80),
  position_role: z.string().trim().min(2, 'Cricket role is required').max(64),
  department: z.string().trim().min(2).max(40).default('CSE'),
  year: z.string().trim().min(2).max(20).default('Senior'),
  team_wing: z.string().trim().min(2).max(40).default('Senior Squad'),
});

const updatePlayerSchema = z.object({
  roll_number: z.string().trim().min(3).max(32).optional(),
  name: z.string().trim().min(2).max(80).optional(),
  position_role: z.string().trim().min(2).max(64).optional(),
  department: z.string().trim().min(2).max(40).optional(),
  year: z.string().trim().min(2).max(20).optional(),
  team_wing: z.string().trim().min(2).max(40).optional(),
  is_archived: z.boolean().optional(),
});

const sessionMetaSchema = z.object({
  date: z.string().regex(DATE_REGEX),
  title: z.string().trim().min(2).max(120),
  session_type: z.string().trim().min(2).max(40).default('Net Practice'),
  venue: z.string().trim().min(2).max(80).default('HITK Main Cricket Ground'),
  notes: z.string().trim().max(300).nullable().optional(),
});

const markAttendanceSchema = z.object({
  entries: z
    .array(
      z.object({
        playerId: z.number().int().positive(),
        date: z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD'),
        status: z.enum(['Present', 'Absent', 'Excused']),
        notes: z.string().trim().max(240).nullable().optional(),
      })
    )
    .max(500)
    .default([]),
  clearDates: z
    .array(z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD'))
    .max(500)
    .default([]),
  sessionMeta: sessionMetaSchema.optional(),
}).refine(
  (payload) => payload.entries.length > 0 || payload.clearDates.length > 0,
  'At least one attendance change is required'
);

const deleteEntrySchema = z.object({
  playerId: z.number().int().positive(),
  date: z.string().regex(DATE_REGEX),
});

const deleteAttendanceDateSchema = z.object({
  date: z.string().regex(DATE_REGEX),
});

export function createApp(db: DatabaseContext, sessionSecret: string) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.VERCEL) {
    app.set('trust proxy', 1);
  }

  const requireAdmin = createRequireAdmin(db, sessionSecret);
  const loginLimiter = createLoginAttemptTracker();
  const allowedOrigins = getAllowedOrigins();

  let backupTimer: NodeJS.Timeout | null = null;
  const persistSideEffects = async () => {
    if (db.isMemory || db.isRemote || db.isServerless) return;
    try {
      await syncMasterExcelFile(db);
    } catch (err) {
      console.error('Auto-Excel sync error:', err);
    }
    if (backupTimer) clearTimeout(backupTimer);
    backupTimer = setTimeout(() => {
      void runAutoBackup(db, BACKUPS_DIR).catch((err) => {
        console.error('Auto-backup error:', err);
      });
    }, 1500);
  };

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS policy'));
      },
    })
  );
  app.use(express.json({ limit: '100kb' }));

  // ---------------------------------------------------------------------------
  // Health & Integrity
  // ---------------------------------------------------------------------------
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const counts = (await queryOne<{
        activePlayers: number;
        archivedPlayers: number;
        totalLogs: number;
        totalSessions: number;
      }>(
        db.client,
        `SELECT
           (SELECT COUNT(*) FROM Players WHERE deleted_at IS NULL AND is_archived = 0) AS activePlayers,
           (SELECT COUNT(*) FROM Players WHERE deleted_at IS NULL AND is_archived = 1) AS archivedPlayers,
           (SELECT COUNT(*) FROM AttendanceLogs) AS totalLogs,
           (SELECT COUNT(DISTINCT date) FROM AttendanceLogs) AS totalSessions`
      )) ?? {
        activePlayers: 0,
        archivedPlayers: 0,
        totalLogs: 0,
        totalSessions: 0,
      };

      const fkRow = await queryOne<{ foreign_keys: number }>(
        db.client,
        'PRAGMA foreign_keys'
      );
      const localOnly = !db.isMemory && !db.isRemote && !db.isServerless;
      const backups = localOnly ? listBackups(BACKUPS_DIR) : [];
      const excelMeta = localOnly ? getMasterExcelInfo() : null;

      res.json({
        status: 'ok',
        engine: db.isRemote ? 'turso-libsql' : 'libsql-local',
        foreignKeys: Number(fkRow?.foreign_keys ?? 1) === 1,
        counts: {
          activePlayers: Number(counts.activePlayers),
          archivedPlayers: Number(counts.archivedPlayers),
          totalLogs: Number(counts.totalLogs),
          totalSessions: Number(counts.totalSessions),
        },
        latestBackupAt: backups[0]?.createdAt ?? null,
        autoExcel: excelMeta
          ? {
              filename: excelMeta.filename,
              lastSyncedAt: excelMeta.lastSyncedAt,
              sizeBytes: excelMeta.sizeBytes,
            }
          : null,
      });
    })
  );

  // ---------------------------------------------------------------------------
  // Admin Auth Routes
  // ---------------------------------------------------------------------------
  app.get(
    '/api/auth/admins',
    asyncHandler(async (_req, res) => {
      const admins = await queryAll<Pick<AdminRecord, 'id' | 'name' | 'role'>>(
        db.client,
        'SELECT id, name, role FROM Admins ORDER BY id ASC'
      );
      res.json({
        admins: admins.map((a) => ({
          id: Number(a.id),
          name: a.name,
          role: a.role,
        })),
      });
    })
  );

  app.get(
    '/api/auth/me',
    asyncHandler(async (req, res) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.json({ authenticated: false, admin: null });
        return;
      }
      const token = authHeader.slice('Bearer '.length).trim();
      const payload = verifyAdminToken(token, sessionSecret);
      if (!payload) {
        res.json({ authenticated: false, admin: null });
        return;
      }
      const admin = await queryOne<Pick<AdminRecord, 'id' | 'name' | 'role'>>(
        db.client,
        'SELECT id, name, role FROM Admins WHERE id = ?',
        [payload.adminId]
      );
      if (!admin) {
        res.json({ authenticated: false, admin: null });
        return;
      }
      res.json({
        authenticated: true,
        admin: { id: Number(admin.id), name: admin.name, role: admin.role },
      });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login input' });
        return;
      }

      const retryAfterSec = loginLimiter.isBlocked(req, parsed.data.adminId);
      if (retryAfterSec !== null) {
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: `Too many failed PIN attempts. Please wait ${Math.ceil(retryAfterSec / 60)} minute(s) before trying again.`,
        });
        return;
      }

      const admin = await queryOne<AdminRecord>(
        db.client,
        'SELECT * FROM Admins WHERE id = ?',
        [parsed.data.adminId]
      );

      if (!admin || !verifyPin(parsed.data.pin, admin.pin_hash)) {
        loginLimiter.recordFailure(req, parsed.data.adminId);
        res.status(401).json({ error: 'Invalid coordinator PIN. Please verify and try again.' });
        return;
      }

      loginLimiter.clearSuccess(req, parsed.data.adminId);
      const safeAdmin = { id: Number(admin.id), name: admin.name, role: admin.role };
      const token = signAdminToken(safeAdmin, sessionSecret);
      res.json({ token, admin: safeAdmin });
    })
  );

  app.post(
    '/api/auth/change-pin',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = changePinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid PIN payload' });
        return;
      }

      const admin = await queryOne<AdminRecord>(
        db.client,
        'SELECT * FROM Admins WHERE id = ?',
        [req.admin!.id]
      );

      if (!admin || !verifyPin(parsed.data.currentPin, admin.pin_hash)) {
        res.status(401).json({ error: 'Current PIN is incorrect.' });
        return;
      }

      const updatedHash = hashPin(parsed.data.newPin);
      await execWrite(db.client, 'UPDATE Admins SET pin_hash = ? WHERE id = ?', [
        updatedHash,
        admin.id,
      ]);
      await persistSideEffects();
      res.json({ message: 'Coordinator PIN updated securely.' });
    })
  );

  // ---------------------------------------------------------------------------
  // Players & Personal Heatmap Stats
  // ---------------------------------------------------------------------------
  app.get(
    '/api/players',
    asyncHandler(async (req, res) => {
      const includeArchived = req.query.includeArchived === 'true';
      const includeDeleted = req.query.includeDeleted === 'true';
      const wing = typeof req.query.wing === 'string' ? req.query.wing : undefined;

      const conditions: string[] = [];
      const params: string[] = [];

      if (!includeDeleted) {
        conditions.push('deleted_at IS NULL');
      }
      if (!includeArchived) {
        conditions.push('is_archived = 0');
      }
      if (wing && wing !== 'All') {
        conditions.push('team_wing = ?');
        params.push(wing);
      }

      const sql = `
        SELECT * FROM Players
        ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
        ORDER BY is_archived ASC, team_wing ASC, name ASC
      `;

      const players = await queryAll<PlayerRecord>(db.client, sql, params);
      const statsMap = await getAllPlayerStatsMap(db);

      const wingsRows = await queryAll<{ team_wing: string }>(
        db.client,
        'SELECT DISTINCT team_wing FROM Players WHERE deleted_at IS NULL ORDER BY team_wing ASC'
      );

      res.json({
        wings: wingsRows.map((r) => r.team_wing),
        players: players.map((p) => {
          const id = Number(p.id);
          return {
            ...p,
            id,
            is_archived: Boolean(p.is_archived),
            stats: statsMap.get(id) ?? {
              presentCount: 0,
              absentCount: 0,
              excusedCount: 0,
              totalSessions: 0,
              attendancePct: 0,
              currentStreak: 0,
              maxStreak: 0,
              lastPresentDate: null,
            },
          };
        }),
      });
    })
  );

  app.get(
    '/api/players/:id/heatmap',
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid player ID' });
        return;
      }

      const player = await queryOne<PlayerRecord>(
        db.client,
        'SELECT * FROM Players WHERE id = ?',
        [id]
      );

      if (!player) {
        res.status(404).json({ error: 'Player not found' });
        return;
      }

      const { stats, logs } = await getPlayerHeatmapLogs(db, id);

      res.json({
        player: {
          ...player,
          id: Number(player.id),
          is_archived: Boolean(player.is_archived),
        },
        stats,
        logs,
      });
    })
  );

  app.post(
    '/api/players',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = createPlayerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid player data' });
        return;
      }

      const data = parsed.data;
      const duplicate = await queryOne<{ id: number }>(
        db.client,
        'SELECT id FROM Players WHERE roll_number = ? AND deleted_at IS NULL',
        [data.roll_number]
      );

      if (duplicate) {
        res.status(409).json({
          error: `Roll number ${data.roll_number} is already registered on the roster.`,
        });
        return;
      }

      const result = await execWrite(
        db.client,
        `INSERT INTO Players (roll_number, name, position_role, department, year, team_wing)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          data.roll_number,
          data.name,
          data.position_role,
          data.department,
          data.year,
          data.team_wing,
        ]
      );

      const created = (await queryOne<PlayerRecord>(
        db.client,
        'SELECT * FROM Players WHERE id = ?',
        [result.lastInsertRowid]
      ))!;

      await persistSideEffects();
      res.status(201).json({
        player: {
          ...created,
          id: Number(created.id),
          is_archived: Boolean(created.is_archived),
        },
      });
    })
  );

  app.patch(
    '/api/players/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid player ID' });
        return;
      }

      const existing = await queryOne<PlayerRecord>(
        db.client,
        'SELECT * FROM Players WHERE id = ? AND deleted_at IS NULL',
        [id]
      );

      if (!existing) {
        res.status(404).json({ error: 'Player not found' });
        return;
      }

      const parsed = updatePlayerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update fields' });
        return;
      }

      const updates = parsed.data;
      if (updates.roll_number && updates.roll_number !== existing.roll_number) {
        const clash = await queryOne<{ id: number }>(
          db.client,
          'SELECT id FROM Players WHERE roll_number = ? AND id != ? AND deleted_at IS NULL',
          [updates.roll_number, id]
        );
        if (clash) {
          res.status(409).json({
            error: `Roll number ${updates.roll_number} is assigned to another player.`,
          });
          return;
        }
      }

      await execWrite(
        db.client,
        `UPDATE Players
         SET roll_number = ?,
             name = ?,
             position_role = ?,
             department = ?,
             year = ?,
             team_wing = ?,
             is_archived = ?
         WHERE id = ?`,
        [
          updates.roll_number ?? existing.roll_number,
          updates.name ?? existing.name,
          updates.position_role ?? existing.position_role,
          updates.department ?? existing.department,
          updates.year ?? existing.year,
          updates.team_wing ?? existing.team_wing,
          updates.is_archived !== undefined
            ? updates.is_archived
              ? 1
              : 0
            : Number(existing.is_archived),
          id,
        ]
      );

      const updated = (await queryOne<PlayerRecord>(
        db.client,
        'SELECT * FROM Players WHERE id = ?',
        [id]
      ))!;

      await persistSideEffects();
      res.json({
        player: {
          ...updated,
          id: Number(updated.id),
          is_archived: Boolean(updated.is_archived),
        },
      });
    })
  );

  app.delete(
    '/api/players/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid player ID' });
        return;
      }

      const existing = await queryOne<PlayerRecord>(
        db.client,
        'SELECT * FROM Players WHERE id = ? AND deleted_at IS NULL',
        [id]
      );

      if (!existing) {
        res.status(404).json({ error: 'Player not found' });
        return;
      }

      const outcome = await runTransaction(db, async (tx) => {
        const logCountRow = await queryOne<{ count: number }>(
          tx,
          'SELECT COUNT(*) AS count FROM AttendanceLogs WHERE player_id = ?',
          [id]
        );
        const logCount = Number(logCountRow?.count ?? 0);

        if (logCount === 0) {
          await execWrite(tx, 'DELETE FROM Players WHERE id = ?', [id]);
          return { action: 'hard_deleted' as const, preservedLogsCount: 0 };
        }

        await execWrite(
          tx,
          "UPDATE Players SET deleted_at = datetime('now'), is_archived = 1 WHERE id = ?",
          [id]
        );
        return { action: 'soft_deleted' as const, preservedLogsCount: logCount };
      });

      await persistSideEffects();
      res.json(outcome);
    })
  );

  // ---------------------------------------------------------------------------
  // Attendance Grid & Atomic Marking
  // ---------------------------------------------------------------------------
  app.get(
    '/api/attendance',
    asyncHandler(async (req, res) => {
      const date =
        typeof req.query.date === 'string' && DATE_REGEX.test(req.query.date)
          ? req.query.date
          : new Date().toISOString().slice(0, 10);
      const wing = typeof req.query.wing === 'string' ? req.query.wing : undefined;

      const sessionMeta = await queryOne<SessionMetaRecord & { updatedByName: string }>(
        db.client,
        `SELECT s.*, adm.name AS updatedByName
         FROM Sessions s
         JOIN Admins adm ON adm.id = s.updated_by_admin_id
         WHERE s.date = ?`,
        [date]
      );

      const params: string[] = [date];
      let wingFilter = '';
      if (wing && wing !== 'All') {
        wingFilter = 'AND p.team_wing = ?';
        params.push(wing);
      }

      const rows = await queryAll<{
        id: number;
        roll_number: string;
        name: string;
        position_role: string;
        department: string;
        year: string;
        team_wing: string;
        is_archived: number;
        deleted_at: string | null;
        status: AttendanceStatus | null;
        notes: string | null;
        marked_by: string | null;
        updated_at: string | null;
      }>(
        db.client,
        `SELECT
           p.id,
           p.roll_number,
           p.name,
           p.position_role,
           p.department,
           p.year,
           p.team_wing,
           p.is_archived,
           p.deleted_at,
           a.status,
           a.notes,
           adm.name AS marked_by,
           a.updated_at
         FROM Players p
         LEFT JOIN AttendanceLogs a ON a.player_id = p.id AND a.date = ?
         LEFT JOIN Admins adm ON adm.id = a.marked_by_admin_id
         WHERE ((p.deleted_at IS NULL AND p.is_archived = 0) OR a.id IS NOT NULL)
         ${wingFilter}
         ORDER BY p.deleted_at IS NOT NULL ASC, p.is_archived ASC, p.team_wing ASC, p.name ASC`,
        params
      );

      const recentDates = await queryAll<{
        date: string;
        presentCount: number;
        totalCount: number;
        title: string | null;
      }>(
        db.client,
        `SELECT
           a.date,
           SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS presentCount,
           COUNT(*) AS totalCount,
           s.title
         FROM AttendanceLogs a
         LEFT JOIN Sessions s ON s.date = a.date
         GROUP BY a.date
         ORDER BY a.date DESC
         LIMIT 20`
      );

      res.json({
        date,
        sessionMeta: sessionMeta ?? null,
        roster: rows.map((r) => ({
          ...r,
          id: Number(r.id),
          is_archived: Boolean(r.is_archived),
        })),
        recentDates: recentDates.map((d) => ({
          ...d,
          presentCount: Number(d.presentCount),
          totalCount: Number(d.totalCount),
        })),
      });
    })
  );

  app.get(
    '/api/attendance/grid',
    asyncHandler(async (req, res) => {
      const endDate =
        typeof req.query.endDate === 'string' && DATE_REGEX.test(req.query.endDate)
          ? req.query.endDate
          : new Date().toISOString().slice(0, 10);
      const days = Math.min(Math.max(Number(req.query.days) || 10, 3), 31);
      const wing = typeof req.query.wing === 'string' ? req.query.wing : undefined;

      const endObj = new Date(`${endDate}T00:00:00`);
      const dates: string[] = [];
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(endObj);
        d.setDate(endObj.getDate() - i);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        dates.push(`${y}-${m}-${day}`);
      }

      const startDate = dates[0];
      const playerParams: string[] = [];
      let wingSql = '';
      if (wing && wing !== 'All') {
        wingSql = 'AND team_wing = ?';
        playerParams.push(wing);
      }

      const players = await queryAll<PlayerRecord>(
        db.client,
        `SELECT * FROM Players
         WHERE deleted_at IS NULL AND is_archived = 0 ${wingSql}
         ORDER BY team_wing ASC, name ASC`,
        playerParams
      );

      const logs = await queryAll<{
        player_id: number;
        date: string;
        status: AttendanceStatus;
        notes: string | null;
      }>(
        db.client,
        `SELECT player_id, date, status, notes
         FROM AttendanceLogs
         WHERE date >= ? AND date <= ?`,
        [startDate, endDate]
      );

      const sessions = await queryAll<SessionMetaRecord>(
        db.client,
        'SELECT * FROM Sessions WHERE date >= ? AND date <= ?',
        [startDate, endDate]
      );

      res.json({
        dates,
        players: players.map((p) => ({
          ...p,
          id: Number(p.id),
          is_archived: Boolean(p.is_archived),
        })),
        logs: logs.map((l) => ({
          ...l,
          player_id: Number(l.player_id),
        })),
        sessions,
      });
    })
  );

  app.put(
    '/api/attendance/mark',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = markAttendanceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid attendance payload' });
        return;
      }

      const { entries, clearDates, sessionMeta } = parsed.data;
      const adminId = req.admin!.id;

      try {
        const { savedCount, deletedCount } = await runTransaction(db, async (tx) => {
          if (sessionMeta) {
            await execWrite(
              tx,
              `INSERT INTO Sessions (date, title, session_type, venue, notes, updated_by_admin_id, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
               ON CONFLICT(date) DO UPDATE SET
                 title = excluded.title,
                 session_type = excluded.session_type,
                 venue = excluded.venue,
                 notes = excluded.notes,
                 updated_by_admin_id = excluded.updated_by_admin_id,
                 updated_at = datetime('now')`,
              [
                sessionMeta.date,
                sessionMeta.title,
                sessionMeta.session_type,
                sessionMeta.venue,
                sessionMeta.notes ?? null,
                adminId,
              ]
            );
          }

          let deletedCount = 0;
          for (const date of clearDates) {
            const result = await execWrite(
              tx,
              'DELETE FROM AttendanceLogs WHERE date = ?',
              [date]
            );
            deletedCount += result.rowsAffected;
          }

          let count = 0;
          for (const entry of entries) {
            const exists = await queryOne<{ id: number }>(
              tx,
              'SELECT id FROM Players WHERE id = ? AND deleted_at IS NULL',
              [entry.playerId]
            );
            if (!exists) {
              throw new Error(`Player #${entry.playerId} does not exist or has been removed.`);
            }

            await execWrite(
              tx,
              `INSERT INTO AttendanceLogs (player_id, date, status, marked_by_admin_id, notes, updated_at)
               VALUES (?, ?, ?, ?, ?, datetime('now'))
               ON CONFLICT(player_id, date) DO UPDATE SET
                 status = excluded.status,
                 marked_by_admin_id = excluded.marked_by_admin_id,
                 notes = excluded.notes,
                 updated_at = datetime('now')`,
              [
                entry.playerId,
                entry.date,
                entry.status,
                adminId,
                entry.notes ?? null,
              ]
            );
            count++;
          }
          return { savedCount: count, deletedCount };
        });

        await persistSideEffects();
        res.json({
          savedCount,
          deletedCount,
          markedBy: req.admin!.name,
          message: 'Attendance saved successfully',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Transaction failed';
        res.status(400).json({ error: message });
      }
    })
  );

  app.put(
    '/api/sessions',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = sessionMetaSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid session details' });
        return;
      }
      const meta = parsed.data;
      await execWrite(
        db.client,
        `INSERT INTO Sessions (date, title, session_type, venue, notes, updated_by_admin_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(date) DO UPDATE SET
           title = excluded.title,
           session_type = excluded.session_type,
           venue = excluded.venue,
           notes = excluded.notes,
           updated_by_admin_id = excluded.updated_by_admin_id,
           updated_at = datetime('now')`,
        [
          meta.date,
          meta.title,
          meta.session_type,
          meta.venue,
          meta.notes ?? null,
          req.admin!.id,
        ]
      );

      await persistSideEffects();
      res.json({ message: 'Session details saved', session: meta });
    })
  );

  app.delete(
    '/api/attendance/entry',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = deleteEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid playerId or date' });
        return;
      }

      const result = await runTransaction(db, async (tx) => {
        return execWrite(
          tx,
          'DELETE FROM AttendanceLogs WHERE player_id = ? AND date = ?',
          [parsed.data.playerId, parsed.data.date]
        );
      });

      await persistSideEffects();
      res.json({ deleted: result.rowsAffected > 0 });
    })
  );

  app.delete(
    '/api/attendance/date',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const parsed = deleteAttendanceDateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid date' });
        return;
      }

      const result = await runTransaction(db, async (tx) =>
        execWrite(tx, 'DELETE FROM AttendanceLogs WHERE date = ?', [parsed.data.date])
      );

      await persistSideEffects();
      res.json({ deletedCount: result.rowsAffected });
    })
  );

  // ---------------------------------------------------------------------------
  // Excel Export & Backups
  // ---------------------------------------------------------------------------
  app.get(
    '/api/export/excel',
    asyncHandler(async (req, res) => {
      const wing = typeof req.query.wing === 'string' ? req.query.wing : undefined;
      const startDate =
        typeof req.query.startDate === 'string' && DATE_REGEX.test(req.query.startDate)
          ? req.query.startDate
          : undefined;
      const endDate =
        typeof req.query.endDate === 'string' && DATE_REGEX.test(req.query.endDate)
          ? req.query.endDate
          : undefined;
      const includeArchived = req.query.includeArchived !== 'false';

      const buffer = await buildAttendanceWorkbookBuffer(db, {
        wing,
        startDate,
        endDate,
        includeArchived,
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      const wingTag =
        wing && wing !== 'All'
          ? `_${wing.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
          : '_all-squads';
      const filename = `HITK_Cricket_Attendance${wingTag}_${dateTag}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    })
  );

  app.get('/api/backups', requireAdmin, (_req, res) => {
    const localOnly = !db.isMemory && !db.isRemote && !db.isServerless;
    res.json({
      mode: db.isRemote ? 'turso-managed' : 'local-snapshots',
      backups: localOnly ? listBackups(BACKUPS_DIR) : [],
    });
  });

  app.post(
    '/api/backups/run',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      if (db.isRemote || db.isServerless) {
        res.json({
          created: null,
          mode: 'turso-managed',
          backups: [],
        });
        return;
      }
      const created = await runAutoBackup(db, BACKUPS_DIR);
      res.json({
        created: created ? path.basename(created) : null,
        mode: 'local-snapshots',
        backups: db.isMemory ? [] : listBackups(BACKUPS_DIR),
      });
    })
  );

  // Serve built frontend locally in production (Vercel serves client/dist via CDN)
  if (!process.env.VERCEL) {
    const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
    if (fs.existsSync(clientDist)) {
      app.use(express.static(clientDist));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) {
          next();
          return;
        }
        res.sendFile(path.join(clientDist, 'index.html'));
      });
    }
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
