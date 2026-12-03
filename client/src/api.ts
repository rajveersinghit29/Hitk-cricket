import type {
  AdminUser,
  AttendanceStatus,
  BackupEntry,
  HealthInfo,
  HeatmapLogPoint,
  Player,
  PlayerStats,
  RecentSessionSummary,
  RosterAttendanceRow,
  SessionMeta,
} from './types';

const TOKEN_STORAGE_KEY = 'hitk_admin_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore non-json error
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export const api = {
  getHealth: () => request<HealthInfo>('/api/health'),

  getAdmins: () => request<{ admins: AdminUser[] }>('/api/auth/admins'),

  getMe: () => request<{ authenticated: boolean; admin: AdminUser | null }>('/api/auth/me'),

  login: (adminId: number, pin: string) =>
    request<{ token: string; admin: AdminUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ adminId, pin }),
    }),

  changePin: (currentPin: string, newPin: string) =>
    request<{ message: string }>('/api/auth/change-pin', {
      method: 'POST',
      body: JSON.stringify({ currentPin, newPin }),
    }),

  getPlayers: (params: { includeArchived?: boolean; wing?: string } = {}) => {
    const sp = new URLSearchParams();
    if (params.includeArchived) sp.set('includeArchived', 'true');
    if (params.wing && params.wing !== 'All') sp.set('wing', params.wing);
    const qs = sp.toString();
    return request<{ wings: string[]; players: Player[] }>(
      `/api/players${qs ? `?${qs}` : ''}`
    );
  },

  getPlayerHeatmap: (playerId: number) =>
    request<{
      player: Player;
      stats: PlayerStats;
      logs: HeatmapLogPoint[];
    }>(`/api/players/${playerId}/heatmap`),

  createPlayer: (payload: {
    roll_number: string;
    name: string;
    position_role: string;
    department: string;
    year: string;
    team_wing: string;
  }) =>
    request<{ player: Player }>('/api/players', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePlayer: (
    id: number,
    payload: Partial<{
      roll_number: string;
      name: string;
      position_role: string;
      department: string;
      year: string;
      team_wing: string;
      is_archived: boolean;
    }>
  ) =>
    request<{ player: Player }>(`/api/players/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deletePlayer: (id: number) =>
    request<{ action: 'soft_deleted' | 'hard_deleted'; preservedLogsCount: number }>(
      `/api/players/${id}`,
      { method: 'DELETE' }
    ),

  getAttendanceByDate: (date: string, wing?: string) => {
    const sp = new URLSearchParams({ date });
    if (wing && wing !== 'All') sp.set('wing', wing);
    return request<{
      date: string;
      sessionMeta: SessionMeta | null;
      roster: RosterAttendanceRow[];
      recentDates: RecentSessionSummary[];
    }>(`/api/attendance?${sp.toString()}`);
  },

  getAttendanceGrid: (endDate: string, days = 10, wing?: string) => {
    const sp = new URLSearchParams({ endDate, days: String(days) });
    if (wing && wing !== 'All') sp.set('wing', wing);
    return request<{
      dates: string[];
      players: Player[];
      logs: Array<{
        player_id: number;
        date: string;
        status: AttendanceStatus;
        notes: string | null;
      }>;
      sessions: SessionMeta[];
    }>(`/api/attendance/grid?${sp.toString()}`);
  },

  markAttendance: (payload: {
    entries: Array<{
      playerId: number;
      date: string;
      status: AttendanceStatus;
      notes?: string | null;
    }>;
    sessionMeta?: {
      date: string;
      title: string;
      session_type: string;
      venue: string;
      notes?: string | null;
    };
  }) =>
    request<{ savedCount: number; markedBy: string; message: string }>(
      '/api/attendance/mark',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  saveSessionMeta: (payload: {
    date: string;
    title: string;
    session_type: string;
    venue: string;
    notes?: string | null;
  }) =>
    request<{ message: string; session: SessionMeta }>('/api/sessions', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  clearAttendanceEntry: (playerId: number, date: string) =>
    request<{ deleted: boolean }>('/api/attendance/entry', {
      method: 'DELETE',
      body: JSON.stringify({ playerId, date }),
    }),

  clearAttendanceForDate: (date: string) =>
    request<{ deletedCount: number }>('/api/attendance/date', {
      method: 'DELETE',
      body: JSON.stringify({ date }),
    }),

  getBackups: () => request<{ backups: BackupEntry[] }>('/api/backups'),

  runBackup: () =>
    request<{ created: string | null; backups: BackupEntry[] }>('/api/backups/run', {
      method: 'POST',
    }),

  downloadExcelUrl: (params: { wing?: string; startDate?: string; endDate?: string } = {}) => {
    const sp = new URLSearchParams();
    if (params.wing && params.wing !== 'All') sp.set('wing', params.wing);
    if (params.startDate) sp.set('startDate', params.startDate);
    if (params.endDate) sp.set('endDate', params.endDate);
    const qs = sp.toString();
    return `/api/export/excel${qs ? `?${qs}` : ''}`;
  },
};
