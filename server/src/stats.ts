import { queryAll, type AttendanceStatus, type DatabaseContext } from './db.js';

export interface PlayerStats {
  presentCount: number;
  absentCount: number;
  excusedCount: number;
  totalSessions: number;
  attendancePct: number;
  currentStreak: number;
  maxStreak: number;
  lastPresentDate: string | null;
}

export interface LogPoint {
  date: string;
  status: AttendanceStatus;
  notes: string | null;
  markedBy: string;
  updatedAt: string;
  sessionTitle: string | null;
  sessionType: string | null;
  venue: string | null;
}

export function computeStreaksFromLogs(
  logsAsc: Array<{ date: string; status: AttendanceStatus }>
): PlayerStats {
  let presentCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let runningStreak = 0;
  let maxStreak = 0;
  let lastPresentDate: string | null = null;

  for (const log of logsAsc) {
    if (log.status === 'Present') {
      presentCount++;
      runningStreak++;
      if (runningStreak > maxStreak) {
        maxStreak = runningStreak;
      }
      lastPresentDate = log.date;
    } else if (log.status === 'Absent') {
      absentCount++;
      runningStreak = 0;
    } else if (log.status === 'Excused') {
      excusedCount++;
    }
  }

  const totalSessions = presentCount + absentCount + excusedCount;
  const attendancePct =
    totalSessions > 0 ? Math.round((presentCount / totalSessions) * 1000) / 10 : 0;

  return {
    presentCount,
    absentCount,
    excusedCount,
    totalSessions,
    attendancePct,
    currentStreak: runningStreak,
    maxStreak,
    lastPresentDate,
  };
}

export async function getAllPlayerStatsMap(
  db: DatabaseContext
): Promise<Map<number, PlayerStats>> {
  const rows = await queryAll<{
    player_id: number;
    date: string;
    status: AttendanceStatus;
  }>(
    db.client,
    'SELECT player_id, date, status FROM AttendanceLogs ORDER BY player_id ASC, date ASC'
  );

  const grouped = new Map<number, Array<{ date: string; status: AttendanceStatus }>>();
  for (const row of rows) {
    const pid = Number(row.player_id);
    let list = grouped.get(pid);
    if (!list) {
      list = [];
      grouped.set(pid, list);
    }
    list.push({ date: row.date, status: row.status });
  }

  const result = new Map<number, PlayerStats>();
  for (const [playerId, logs] of grouped.entries()) {
    result.set(playerId, computeStreaksFromLogs(logs));
  }
  return result;
}

export async function getPlayerHeatmapLogs(
  db: DatabaseContext,
  playerId: number
): Promise<{ stats: PlayerStats; logs: LogPoint[] }> {
  const rows = await queryAll<LogPoint>(
    db.client,
    `SELECT
       a.date AS date,
       a.status AS status,
       a.notes AS notes,
       adm.name AS markedBy,
       a.updated_at AS updatedAt,
       s.title AS sessionTitle,
       s.session_type AS sessionType,
       s.venue AS venue
     FROM AttendanceLogs a
     JOIN Admins adm ON adm.id = a.marked_by_admin_id
     LEFT JOIN Sessions s ON s.date = a.date
     WHERE a.player_id = ?
     ORDER BY a.date ASC`,
    [playerId]
  );

  const stats = computeStreaksFromLogs(rows);
  return { stats, logs: rows };
}
