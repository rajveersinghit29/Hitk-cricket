import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPORTS_DIR,
  MASTER_EXCEL_PATH,
  queryAll,
  type AttendanceStatus,
  type DatabaseContext,
  type PlayerRecord,
} from './db.js';
import { getAllPlayerStatsMap } from './stats.js';

export interface ExportOptions {
  wing?: string;
  startDate?: string;
  endDate?: string;
  includeArchived?: boolean;
}

export interface AutoExcelSyncInfo {
  filename: string;
  filePath: string;
  lastSyncedAt: string | null;
  sizeBytes: number;
}

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

export function sanitizeExcelCell(value: string): string {
  if (!value || value === '-') return value;
  return FORMULA_TRIGGER_RE.test(value) ? `'${value}` : value;
}

export async function buildAttendanceWorkbookBuffer(
  db: DatabaseContext,
  options: ExportOptions = {}
): Promise<Buffer> {
  const { wing, startDate, endDate, includeArchived = true } = options;

  const playerWhere: string[] = [];
  const playerParams: string[] = [];

  if (!includeArchived) {
    playerWhere.push('is_archived = 0 AND deleted_at IS NULL');
  }
  if (wing && wing !== 'All') {
    playerWhere.push('team_wing = ?');
    playerParams.push(wing);
  }

  const playersQuery = `
    SELECT * FROM Players
    ${playerWhere.length ? `WHERE ${playerWhere.join(' AND ')}` : ''}
    ORDER BY deleted_at IS NOT NULL ASC, is_archived ASC, team_wing ASC, name ASC
  `;
  const players = await queryAll<PlayerRecord>(db.client, playersQuery, playerParams);
  const statsMap = await getAllPlayerStatsMap(db);

  const logWhere: string[] = [];
  const logParams: string[] = [];
  if (startDate) {
    logWhere.push('a.date >= ?');
    logParams.push(startDate);
  }
  if (endDate) {
    logWhere.push('a.date <= ?');
    logParams.push(endDate);
  }
  if (wing && wing !== 'All') {
    logWhere.push('p.team_wing = ?');
    logParams.push(wing);
  }

  const logs = await queryAll<{
    id: number;
    player_id: number;
    roll_number: string;
    player_name: string;
    team_wing: string;
    position_role: string;
    date: string;
    status: AttendanceStatus;
    notes: string | null;
    marked_by: string;
    updated_at: string;
    session_title: string | null;
    session_type: string | null;
    venue: string | null;
  }>(
    db.client,
    `SELECT
       a.id,
       a.player_id,
       p.roll_number,
       p.name AS player_name,
       p.team_wing,
       p.position_role,
       a.date,
       a.status,
       a.notes,
       adm.name AS marked_by,
       a.updated_at,
       s.title AS session_title,
       s.session_type AS session_type,
       s.venue AS venue
     FROM AttendanceLogs a
     JOIN Players p ON p.id = a.player_id
     JOIN Admins adm ON adm.id = a.marked_by_admin_id
     LEFT JOIN Sessions s ON s.date = a.date
     ${logWhere.length ? `WHERE ${logWhere.join(' AND ')}` : ''}
     ORDER BY a.date DESC, p.team_wing ASC, p.name ASC`,
    logParams
  );

  const workbook = XLSX.utils.book_new();

  // Sheet 1: Standalone Date-Wise Attendance Register
  const uniqueDatesDesc = Array.from(new Set(logs.map((l) => l.date))).sort().reverse();
  const matrixMap = new Map<string, AttendanceStatus>();
  for (const log of logs) {
    matrixMap.set(`${Number(log.player_id)}:${log.date}`, log.status);
  }

  const registerBanner = [
    ['Heritage Institute of Technology, Kolkata | HITK Cricket Club Date-Wise Attendance Register'],
    [
      `Generated: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
      wing && wing !== 'All' ? `Squad: ${wing}` : 'All Cricket Squads',
      'Codes: P = Present | A = Absent | E = Excused | - = No Session',
    ],
    [],
    [
      'Roll Number',
      'Cricketer Name',
      'Squad',
      'Cricket Role',
      'Status',
      'Present',
      'Absent',
      'Excused',
      'Attendance %',
      'Current Streak',
      ...uniqueDatesDesc,
    ],
  ];

  const registerRows = players.map((p) => {
    const pid = Number(p.id);
    const s = statsMap.get(pid) ?? {
      presentCount: 0,
      absentCount: 0,
      excusedCount: 0,
      totalSessions: 0,
      attendancePct: 0,
      currentStreak: 0,
      maxStreak: 0,
      lastPresentDate: null,
    };
    const rosterStatus = p.deleted_at
      ? 'Removed'
      : p.is_archived
        ? 'Archived'
        : 'Active';

    return [
      sanitizeExcelCell(p.roll_number),
      sanitizeExcelCell(p.name),
      sanitizeExcelCell(p.team_wing),
      sanitizeExcelCell(p.position_role),
      rosterStatus,
      s.presentCount,
      s.absentCount,
      s.excusedCount,
      `${s.attendancePct.toFixed(1)}%`,
      s.currentStreak,
      ...uniqueDatesDesc.map((d) => {
        const st = matrixMap.get(`${pid}:${d}`);
        if (st === 'Present') return 'P';
        if (st === 'Absent') return 'A';
        if (st === 'Excused') return 'E';
        return '-';
      }),
    ];
  });

  const dailyPresentTotals = [
    '',
    'DAILY PRESENT TOTAL',
    '',
    '',
    '',
    players.reduce((acc, p) => acc + (statsMap.get(Number(p.id))?.presentCount ?? 0), 0),
    players.reduce((acc, p) => acc + (statsMap.get(Number(p.id))?.absentCount ?? 0), 0),
    players.reduce((acc, p) => acc + (statsMap.get(Number(p.id))?.excusedCount ?? 0), 0),
    '',
    '',
    ...uniqueDatesDesc.map((d) => {
      let present = 0;
      for (const p of players) {
        if (matrixMap.get(`${Number(p.id)}:${d}`) === 'Present') present++;
      }
      return present;
    }),
  ];

  const registerSheet = XLSX.utils.aoa_to_sheet([
    ...registerBanner,
    ...registerRows,
    [],
    dailyPresentTotals,
  ]);
  registerSheet['!cols'] = [
    { wch: 15 },
    { wch: 24 },
    { wch: 14 },
    { wch: 25 },
    { wch: 10 },
    { wch: 9 },
    { wch: 9 },
    { wch: 9 },
    { wch: 13 },
    { wch: 14 },
    ...uniqueDatesDesc.map(() => ({ wch: 12 })),
  ];
  XLSX.utils.book_append_sheet(workbook, registerSheet, 'Date-Wise Register');

  // Sheet 2: Executive Player Summary
  const summaryHeader = [
    ['Heritage Institute of Technology, Kolkata | Cricket Squad Summary'],
    [
      `Generated: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
      wing && wing !== 'All' ? `Squad: ${wing}` : 'All Cricket Squads',
      startDate || endDate
        ? `Range: ${startDate || 'Start'} to ${endDate || 'Present'}`
        : 'Full Recorded History',
    ],
    [],
    [
      'Roll Number',
      'Cricketer Name',
      'Squad',
      'Cricket Role',
      'Dept',
      'Year',
      'Roster Status',
      'Present',
      'Absent',
      'Excused',
      'Total Sessions',
      'Attendance %',
      'Current Streak',
      'Max Streak',
      'Last Present Date',
    ],
  ];

  const summaryRows = players.map((p) => {
    const pid = Number(p.id);
    const s = statsMap.get(pid) ?? {
      presentCount: 0,
      absentCount: 0,
      excusedCount: 0,
      totalSessions: 0,
      attendancePct: 0,
      currentStreak: 0,
      maxStreak: 0,
      lastPresentDate: null,
    };
    const rosterStatus = p.deleted_at
      ? 'Removed (Historical)'
      : p.is_archived
        ? 'Archived'
        : 'Active';

    return [
      sanitizeExcelCell(p.roll_number),
      sanitizeExcelCell(p.name),
      sanitizeExcelCell(p.team_wing),
      sanitizeExcelCell(p.position_role),
      sanitizeExcelCell(p.department),
      sanitizeExcelCell(p.year),
      rosterStatus,
      s.presentCount,
      s.absentCount,
      s.excusedCount,
      s.totalSessions,
      `${s.attendancePct.toFixed(1)}%`,
      s.currentStreak,
      s.maxStreak,
      s.lastPresentDate ?? '-',
    ];
  });

  const summarySheet = XLSX.utils.aoa_to_sheet([...summaryHeader, ...summaryRows]);
  summarySheet['!cols'] = [
    { wch: 15 },
    { wch: 24 },
    { wch: 14 },
    { wch: 26 },
    { wch: 18 },
    { wch: 10 },
    { wch: 18 },
    { wch: 9 },
    { wch: 9 },
    { wch: 9 },
    { wch: 14 },
    { wch: 13 },
    { wch: 14 },
    { wch: 12 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Player Summary');

  // Sheet 3: Detailed Session & Audit Log
  const auditHeader = [
    'Log ID',
    'Date',
    'Session Title',
    'Session Type',
    'Venue',
    'Roll Number',
    'Cricketer Name',
    'Squad',
    'Status',
    'Coach Notes',
    'Marked By',
    'Last Updated (UTC)',
  ];
  const auditRows = logs.map((l) => [
    Number(l.id),
    l.date,
    sanitizeExcelCell(l.session_title ?? 'Net Practice'),
    sanitizeExcelCell(l.session_type ?? 'Net Practice'),
    sanitizeExcelCell(l.venue ?? 'HITK Main Cricket Ground'),
    sanitizeExcelCell(l.roll_number),
    sanitizeExcelCell(l.player_name),
    sanitizeExcelCell(l.team_wing),
    l.status,
    sanitizeExcelCell(l.notes ?? ''),
    sanitizeExcelCell(l.marked_by),
    l.updated_at,
  ]);
  const auditSheet = XLSX.utils.aoa_to_sheet([auditHeader, ...auditRows]);
  auditSheet['!cols'] = [
    { wch: 8 },
    { wch: 12 },
    { wch: 36 },
    { wch: 18 },
    { wch: 24 },
    { wch: 15 },
    { wch: 24 },
    { wch: 14 },
    { wch: 10 },
    { wch: 26 },
    { wch: 26 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(workbook, auditSheet, 'Session & Audit Log');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export async function syncMasterExcelFile(
  db: DatabaseContext,
  targetPath: string = MASTER_EXCEL_PATH
): Promise<AutoExcelSyncInfo | null> {
  if (db.isMemory || db.isRemote || db.isServerless) return null;

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const buffer = await buildAttendanceWorkbookBuffer(db, { includeArchived: true });
  const tempPath = `${targetPath}.tmp`;
  fs.writeFileSync(tempPath, buffer);
  fs.renameSync(tempPath, targetPath);

  const stat = fs.statSync(targetPath);
  return {
    filename: path.basename(targetPath),
    filePath: targetPath,
    lastSyncedAt: stat.mtime.toISOString(),
    sizeBytes: stat.size,
  };
}

export function getMasterExcelInfo(
  targetPath: string = MASTER_EXCEL_PATH
): AutoExcelSyncInfo {
  if (!fs.existsSync(targetPath)) {
    return {
      filename: path.basename(targetPath),
      filePath: targetPath,
      lastSyncedAt: null,
      sizeBytes: 0,
    };
  }
  const stat = fs.statSync(targetPath);
  return {
    filename: path.basename(targetPath),
    filePath: targetPath,
    lastSyncedAt: stat.mtime.toISOString(),
    sizeBytes: stat.size,
  };
}

export { EXPORTS_DIR };
