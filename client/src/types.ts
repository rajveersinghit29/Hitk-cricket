export type AttendanceStatus = 'Present' | 'Absent' | 'Excused';

export interface AdminUser {
  id: number;
  name: string;
  role: string;
}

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

export interface Player {
  id: number;
  roll_number: string;
  name: string;
  position_role: string;
  department: string;
  year: string;
  team_wing: string;
  is_archived: boolean;
  deleted_at: string | null;
  created_at: string;
  stats: PlayerStats;
}

export interface RosterAttendanceRow {
  id: number;
  roll_number: string;
  name: string;
  position_role: string;
  department: string;
  year: string;
  team_wing: string;
  is_archived: boolean;
  deleted_at: string | null;
  status: AttendanceStatus | null;
  notes: string | null;
  marked_by: string | null;
  updated_at: string | null;
}

export interface SessionMeta {
  date: string;
  title: string;
  session_type: string;
  venue: string;
  notes: string | null;
  updated_by_admin_id?: number;
  updatedByName?: string;
  updated_at?: string;
}

export interface RecentSessionSummary {
  date: string;
  presentCount: number;
  totalCount: number;
  title: string | null;
}

export interface HeatmapLogPoint {
  date: string;
  status: AttendanceStatus;
  notes: string | null;
  markedBy: string;
  updatedAt: string;
  sessionTitle: string | null;
  sessionType: string | null;
  venue: string | null;
}

export interface HealthInfo {
  status: string;
  engine: string;
  foreignKeys: boolean;
  counts: {
    activePlayers: number;
    archivedPlayers: number;
    totalLogs: number;
    totalSessions: number;
  };
  latestBackupAt: string | null;
  autoExcel?: {
    filename: string;
    lastSyncedAt: string | null;
    sizeBytes: number;
  } | null;
}

export interface BackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface PendingDraftMark {
  playerId: number;
  date: string;
  status: AttendanceStatus;
  notes?: string | null;
}
