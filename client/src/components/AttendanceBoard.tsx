import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import type {
  AdminUser,
  AttendanceStatus,
  PendingDraftMark,
  Player,
  RecentSessionSummary,
  RosterAttendanceRow,
} from '../types';
import { TableSkeleton } from './Skeletons';
import { useToast } from './Toast';

const DRAFT_STORAGE_KEY = 'hitk_attendance_draft_v1';
const CLEAR_DATES_STORAGE_KEY = 'hitk_attendance_clear_dates_v1';

interface AttendanceBoardProps {
  selectedWing: string;
  admin: AdminUser | null;
  onRequireAuth: () => void;
  onSelectPlayerHeatmap: (playerId: number) => void;
  onDataMutated: () => void;
}

function getTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftDateISO(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function AttendanceBoard({
  selectedWing,
  admin,
  onRequireAuth,
  onSelectPlayerHeatmap,
  onDataMutated,
}: AttendanceBoardProps) {
  const { showToast } = useToast();
  const [viewMode, setViewMode] = useState<'session' | 'matrix'>('session');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayISO);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clearDateDialogOpen, setClearDateDialogOpen] = useState(false);

  const [roster, setRoster] = useState<RosterAttendanceRow[]>([]);
  const [recentDates, setRecentDates] = useState<RecentSessionSummary[]>([]);
  const [sessionTitle, setSessionTitle] = useState('Morning Net Practice & Bowling Drills');
  const [sessionType, setSessionType] = useState('Net Practice');
  const [sessionVenue, setSessionVenue] = useState('HITK Main Cricket Ground');
  const [metaDirty, setMetaDirty] = useState(false);

  const [matrixDates, setMatrixDates] = useState<string[]>([]);
  const [matrixPlayers, setMatrixPlayers] = useState<Player[]>([]);
  const [matrixMap, setMatrixMap] = useState<Map<string, AttendanceStatus>>(new Map());

  const [pendingDrafts, setPendingDrafts] = useState<Record<string, PendingDraftMark>>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, PendingDraftMark>) : {};
    } catch {
      return {};
    }
  });
  const [pendingClearDates, setPendingClearDates] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CLEAR_DATES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter(
            (date): date is string =>
              typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
          )
        : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const keys = Object.keys(pendingDrafts);
      if (keys.length === 0) {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } else {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(pendingDrafts));
      }
    } catch {
      // ignore storage quota error
    }
  }, [pendingDrafts]);

  useEffect(() => {
    try {
      if (pendingClearDates.length === 0) {
        localStorage.removeItem(CLEAR_DATES_STORAGE_KEY);
      } else {
        localStorage.setItem(CLEAR_DATES_STORAGE_KEY, JSON.stringify(pendingClearDates));
      }
    } catch {
      // ignore storage quota error
    }
  }, [pendingClearDates]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (Object.keys(pendingDrafts).length > 0 || pendingClearDates.length > 0 || metaDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [pendingDrafts, pendingClearDates, metaDirty]);

  const loadSessionData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAttendanceByDate(selectedDate, selectedWing);
      setRoster(res.roster);
      setRecentDates(res.recentDates);
      if (res.sessionMeta) {
        setSessionTitle(res.sessionMeta.title);
        setSessionType(res.sessionMeta.session_type);
        setSessionVenue(res.sessionMeta.venue);
      } else {
        setSessionTitle('Morning Net Practice & Bowling Drills');
        setSessionType('Net Practice');
        setSessionVenue('HITK Main Cricket Ground');
      }
      setMetaDirty(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load attendance sheet',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedWing, showToast]);

  const loadMatrixData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAttendanceGrid(selectedDate, 10, selectedWing);
      setMatrixDates(res.dates);
      setMatrixPlayers(res.players);
      const map = new Map<string, AttendanceStatus>();
      for (const l of res.logs) {
        map.set(`${l.player_id}:${l.date}`, l.status);
      }
      setMatrixMap(map);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load attendance matrix',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedWing, showToast]);

  useEffect(() => {
    if (viewMode === 'session') {
      void loadSessionData();
    } else {
      void loadMatrixData();
    }
  }, [viewMode, loadSessionData, loadMatrixData]);

  const commitMarks = async (
    entries: PendingDraftMark[],
    includeSessionMeta = false,
    clearDates: string[] = []
  ): Promise<{ savedCount: number; deletedCount: number } | null> => {
    if (!admin) {
      setPendingDrafts((prev) => {
        const next = { ...prev };
        for (const item of entries) {
          next[`${item.playerId}:${item.date}`] = item;
        }
        return next;
      });
      setPendingClearDates((prev) => Array.from(new Set([...prev, ...clearDates])));
      onRequireAuth();
      showToast(
        'Unlock Admin Mode to persist marks',
        'info',
        'Your changes are safely staged locally.'
      );
      return null;
    }

    setSaving(true);
    try {
      const result = await api.markAttendance({
        entries,
        clearDates,
        sessionMeta: includeSessionMeta
          ? {
              date: selectedDate,
              title: sessionTitle.trim() || 'Morning Net Practice & Bowling Drills',
              session_type: sessionType,
              venue: sessionVenue.trim() || 'HITK Main Cricket Ground',
            }
          : undefined,
      });

      setPendingDrafts((prev) => {
        const next = { ...prev };
        for (const item of entries) {
          delete next[`${item.playerId}:${item.date}`];
        }
        return next;
      });
      setPendingClearDates((prev) => prev.filter((date) => !clearDates.includes(date)));
      const entriesByKey = new Map(
        entries.map((item) => [`${item.playerId}:${item.date}`, item])
      );
      setRoster((prev) => prev.flatMap((row) => {
        const entry = entriesByKey.get(`${row.id}:${selectedDate}`);
        const isSelectedDateCleared = clearDates.includes(selectedDate);
        if (isSelectedDateCleared && (row.deleted_at || row.is_archived) && !entry) {
          return [];
        }
        const baseRow = isSelectedDateCleared
          ? { ...row, status: null, notes: null, marked_by: null, updated_at: null }
          : row;
        return [
          entry
            ? {
                ...baseRow,
                status: entry.status,
                notes: entry.notes ?? null,
                marked_by: admin.name,
              }
            : baseRow,
        ];
      }));
      setMatrixMap((prev) => {
        const next = new Map(prev);
        for (const date of clearDates) {
          for (const player of matrixPlayers) {
            next.delete(`${player.id}:${date}`);
          }
        }
        for (const item of entries) {
          if (matrixDates.includes(item.date)) {
            next.set(`${item.playerId}:${item.date}`, item.status);
          }
        }
        return next;
      });
      if (includeSessionMeta) setMetaDirty(false);
      if (clearDates.length > 0) {
        setRecentDates((prev) => {
          const next = prev.filter((item) => !clearDates.includes(item.date));
          for (const date of clearDates) {
            const dateEntries = entries.filter((entry) => entry.date === date);
            if (dateEntries.length === 0) continue;
            const previous = prev.find((item) => item.date === date);
            next.push({
              date,
              presentCount: dateEntries.filter((entry) => entry.status === 'Present').length,
              totalCount: dateEntries.length,
              title:
                includeSessionMeta && date === selectedDate
                  ? sessionTitle.trim() || 'Morning Net Practice & Bowling Drills'
                  : previous?.title ?? null,
            });
          }
          return next.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
        });
      }
      onDataMutated();
      return { savedCount: result.savedCount, deletedCount: result.deletedCount };
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
      }
      setPendingDrafts((prev) => {
        const next = { ...prev };
        for (const item of entries) {
          next[`${item.playerId}:${item.date}`] = item;
        }
        return next;
      });
      setPendingClearDates((prev) => Array.from(new Set([...prev, ...clearDates])));
      showToast(
        err instanceof Error ? err.message : 'Failed to save attendance',
        'error',
        'Changes preserved in local draft for retry.'
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const stageMarks = (entries: PendingDraftMark[]) => {
    setPendingDrafts((prev) => {
      const next = { ...prev };
      for (const item of entries) {
        next[`${item.playerId}:${item.date}`] = item;
      }
      return next;
    });
  };

  const handleSingleMark = (
    row: RosterAttendanceRow,
    status: AttendanceStatus,
    notesOverride?: string | null
  ) => {
    const notes = notesOverride !== undefined ? notesOverride : row.notes;
    stageMarks([{ playerId: row.id, date: selectedDate, status, notes }]);
  };

  const handleMarkAllUnmarkedPresent = () => {
    const targets = filteredRoster.filter(
      (row) =>
        !row.is_archived &&
        !row.deleted_at &&
        !(
          pendingDrafts[`${row.id}:${selectedDate}`]?.status ??
          (pendingClearDates.includes(selectedDate) ? null : row.status)
        )
    );
    if (targets.length === 0) {
      showToast('All visible players already have a status for this date', 'info');
      return;
    }
    const entries: PendingDraftMark[] = targets.map((r) => ({
      playerId: r.id,
      date: selectedDate,
      status: 'Present',
      notes: r.notes,
    }));

    stageMarks(entries);
    showToast('Attendance staged', 'info', `Marked ${entries.length} unmarked players Present`);
  };

  const handleMarkAllPresent = () => {
    const targets = roster.filter((row) => !row.is_archived && !row.deleted_at);
    if (targets.length === 0) {
      showToast('No active players to mark Present', 'info');
      return;
    }

    stageMarks(
      targets.map((row) => ({
        playerId: row.id,
        date: selectedDate,
        status: 'Present',
        notes: row.notes,
      }))
    );
    showToast('Attendance staged', 'info', `Marked ${targets.length} active players Present`);
  };

  const handleSaveSessionMeta = async () => {
    if (!admin) {
      onRequireAuth();
      return;
    }
    setSaving(true);
    try {
      await api.saveSessionMeta({
        date: selectedDate,
        title: sessionTitle.trim() || 'Morning Net Practice & Bowling Drills',
        session_type: sessionType,
        venue: sessionVenue.trim() || 'HITK Main Cricket Ground',
      });
      setMetaDirty(false);
      showToast('Session details saved', 'success', sessionTitle);
      void loadSessionData();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
      }
      showToast(err instanceof Error ? err.message : 'Failed to save session info', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClearSelectedDate = () => {
    if (!admin) {
      setClearDateDialogOpen(false);
      onRequireAuth();
      return;
    }

    setPendingClearDates((prev) =>
      prev.includes(selectedDate) ? prev : [...prev, selectedDate]
    );
    setPendingDrafts((prev) =>
      Object.fromEntries(
        Object.entries(prev).filter(([key]) => !key.endsWith(`:${selectedDate}`))
      )
    );
    setClearDateDialogOpen(false);
    showToast(
      'Clear attendance staged',
      'info',
      `Submit Changes to clear all marks for ${selectedDate}.`
    );
  };

  const handleMatrixCellClick = (player: Player, date: string) => {
    const key = `${player.id}:${date}`;
    const savedStatus = pendingClearDates.includes(date) ? null : matrixMap.get(key) ?? null;
    const current = pendingDrafts[key]?.status ?? savedStatus;
    const nextStatus: AttendanceStatus =
      current === null
        ? 'Present'
        : current === 'Present'
          ? 'Absent'
          : current === 'Absent'
            ? 'Excused'
            : 'Present';

    setPendingDrafts((prev) => {
      const next = { ...prev };
      if (nextStatus === savedStatus) {
        delete next[key];
      } else {
        next[key] = {
          playerId: player.id,
          date,
          status: nextStatus,
          notes: prev[key]?.notes,
        };
      }
      return next;
    });
  };

  const handleSyncPendingDrafts = async () => {
    const list = Object.values(pendingDrafts);
    const clearDates = pendingClearDates;
    if (list.length === 0 && clearDates.length === 0) return;
    const includeSessionMeta = viewMode === 'session';
    const result = await commitMarks(list, includeSessionMeta, clearDates);
    if (result) {
      showToast(
        'Attendance submitted',
        'success',
        `Saved ${result.savedCount} marks and cleared ${result.deletedCount} existing marks.`
      );
    }
  };

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roster.filter(
      (r) =>
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.roll_number.toLowerCase().includes(q) ||
        r.position_role.toLowerCase().includes(q)
    );
  }, [roster, searchQuery]);

  const filteredMatrixPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matrixPlayers.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.roll_number.toLowerCase().includes(q) ||
        p.position_role.toLowerCase().includes(q)
    );
  }, [matrixPlayers, searchQuery]);

  const sessionStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let excused = 0;
    let unmarked = 0;
    for (const r of filteredRoster) {
      const effective =
        pendingDrafts[`${r.id}:${selectedDate}`]?.status ??
        (pendingClearDates.includes(selectedDate) ? null : r.status);
      if (effective === 'Present') present++;
      else if (effective === 'Absent') absent++;
      else if (effective === 'Excused') excused++;
      else unmarked++;
    }
    return { present, absent, excused, unmarked, total: filteredRoster.length };
  }, [filteredRoster, pendingDrafts, pendingClearDates, selectedDate]);

  const pendingCount = Object.keys(pendingDrafts).length;
  const pendingTotal = pendingCount + pendingClearDates.length;

  return (
    <div className="space-y-4">
      {pendingTotal > 0 && (
        <div className="rounded-[4px] border border-[#C6972C] bg-[#FDF7E7] dark:bg-[#2B2312] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[#785912] dark:text-amber-200">
              {pendingTotal} attendance {pendingTotal === 1 ? 'change' : 'changes'} ready to submit
            </p>
            <p className="text-xs text-[#92400E] dark:text-amber-400">
              {pendingCount > 0 && `${pendingCount} mark${pendingCount === 1 ? '' : 's'}`}
              {pendingCount > 0 && pendingClearDates.length > 0 && ' · '}
              {pendingClearDates.length > 0 &&
                `${pendingClearDates.length} date${pendingClearDates.length === 1 ? '' : 's'} to clear`}
              {' — changes stay in this browser until submitted.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPendingDrafts({});
                setPendingClearDates([]);
              }}
              className="rounded-[3px] border border-[#C6972C] px-3 py-1.5 text-xs font-semibold text-[#785912] dark:text-amber-300 hover:bg-[#F7EBC7] cursor-pointer"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleSyncPendingDrafts}
              disabled={saving}
              className="rounded-[3px] bg-[#1B4332] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Submitting...' : 'Submit Changes'}
            </button>
          </div>
        </div>
      )}

      {/* Register Controls */}
      <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715]">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftDateISO(d, -1))}
                className="px-2.5 py-1.5 font-mono text-xs font-bold text-[#4D5851] dark:text-stone-300 hover:bg-[#EAE6DC] dark:hover:bg-[#252C28] border-r border-[#C8C3B6] dark:border-[#3A433D] cursor-pointer"
                title="Previous day"
              >
                &lt;
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                aria-label="Session Date"
                className="bg-transparent px-3 py-1.5 text-sm font-mono font-semibold text-[#1A231E] dark:text-white focus:outline-none cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftDateISO(d, 1))}
                className="px-2.5 py-1.5 font-mono text-xs font-bold text-[#4D5851] dark:text-stone-300 hover:bg-[#EAE6DC] dark:hover:bg-[#252C28] border-l border-[#C8C3B6] dark:border-[#3A433D] cursor-pointer"
                title="Next day"
              >
                &gt;
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSelectedDate(getTodayISO())}
              className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] px-3 py-1.5 text-xs font-semibold text-[#1A231E] dark:text-stone-200 hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
            >
              Today
            </button>

            <div className="flex items-center gap-1 rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('session')}
                className={`rounded-[2px] px-3 py-1 text-xs font-semibold cursor-pointer ${
                  viewMode === 'session'
                    ? 'bg-[#FCFBF7] dark:bg-[#222824] text-[#1A231E] dark:text-white border border-[#C8C3B6] dark:border-[#3A433D]'
                    : 'text-[#5B645E] dark:text-stone-400'
                }`}
              >
                Roll-Call
              </button>
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`rounded-[2px] px-3 py-1 text-xs font-semibold cursor-pointer ${
                  viewMode === 'matrix'
                    ? 'bg-[#FCFBF7] dark:bg-[#222824] text-[#1A231E] dark:text-white border border-[#C8C3B6] dark:border-[#3A433D]'
                    : 'text-[#5B645E] dark:text-stone-400'
                }`}
              >
                10-Day Matrix
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, roll #, role..."
              className="flex-1 sm:flex-none sm:w-56 rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-1.5 text-sm focus:outline-none focus:border-[#1B4332]"
            />

            <button
              type="button"
              onClick={() => {
                if (!admin) {
                  onRequireAuth();
                  return;
                }
                setClearDateDialogOpen(true);
              }}
              disabled={saving}
              className="rounded-[3px] border border-[#DDA8A8] px-3 py-1.5 text-xs font-semibold text-[#991B1B] dark:text-red-300 hover:bg-[#FDF2F2] dark:hover:bg-[#2C1818] disabled:opacity-50 cursor-pointer"
            >
              Clear Attendance
            </button>

            {viewMode === 'session' && (
              <>
                <button
                  type="button"
                  onClick={handleMarkAllPresent}
                  disabled={saving}
                  className="rounded-[3px] bg-[#1B4332] px-3.5 py-1.5 text-xs font-semibold text-[#FCFBF7] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  onClick={handleMarkAllUnmarkedPresent}
                  disabled={saving}
                  className="rounded-[3px] border border-[#1B4332] px-3.5 py-1.5 text-xs font-semibold text-[#1B4332] dark:text-emerald-300 hover:bg-[#EEF5F0] dark:hover:bg-[#17281F] disabled:opacity-50 cursor-pointer"
                >
                  Mark Remaining Present
                </button>
              </>
            )}
          </div>
        </div>

        {viewMode === 'session' && (
          <div className="pt-3 border-t border-[#ECE9E0] dark:border-[#2C342F] grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 mb-1">
                Session Title
              </label>
              <input
                type="text"
                value={sessionTitle}
                disabled={!admin}
                onChange={(e) => {
                  setSessionTitle(e.target.value);
                  setMetaDirty(true);
                }}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-1.5 text-sm font-medium disabled:opacity-70 focus:outline-none focus:border-[#1B4332]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 mb-1">
                Session Type
              </label>
              <select
                value={sessionType}
                disabled={!admin}
                onChange={(e) => {
                  setSessionType(e.target.value);
                  setMetaDirty(true);
                }}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-2.5 py-1.5 text-sm disabled:opacity-70"
              >
                <option value="Net Practice">Net Practice</option>
                <option value="Match Simulation">Match Simulation</option>
                <option value="Fielding & Fitness">Fielding & Fitness</option>
                <option value="Tournament Match">Tournament Match</option>
                <option value="Selection Trial">Selection Trial</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 mb-1">
                Ground / Nets Venue
              </label>
              <input
                type="text"
                value={sessionVenue}
                disabled={!admin}
                onChange={(e) => {
                  setSessionVenue(e.target.value);
                  setMetaDirty(true);
                }}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-1.5 text-sm disabled:opacity-70"
              />
            </div>
            <div className="md:col-span-2 flex justify-end">
              {admin ? (
                <button
                  type="button"
                  onClick={handleSaveSessionMeta}
                  disabled={!metaDirty || saving}
                  className="w-full rounded-[3px] border border-[#1A231E] bg-[#1A231E] dark:bg-[#2C342F] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  Save Session Info
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="w-full rounded-[3px] border border-[#C6972C] bg-[#FDF7E7] dark:bg-[#2B2312] px-3 py-1.5 text-xs font-semibold text-[#785912] dark:text-amber-300 cursor-pointer"
                >
                  Read-Only (Unlock)
                </button>
              )}
            </div>
          </div>
        )}

        {recentDates.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-1 pt-1">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#6B746E] shrink-0">
              Recent Dates:
            </span>
            {recentDates.slice(0, 8).map((item) => (
              <button
                key={item.date}
                type="button"
                onClick={() => setSelectedDate(item.date)}
                className={`shrink-0 rounded-[2px] px-2 py-0.5 text-xs font-mono cursor-pointer border ${
                  selectedDate === item.date
                    ? 'border-[#1B4332] bg-[#EEF5F0] dark:bg-[#17281F] text-[#155E3A] dark:text-emerald-300 font-semibold'
                    : 'border-[#D8D4CA] dark:border-[#343C37] text-[#4D5851] dark:text-stone-400 hover:bg-[#F5F3EE] dark:hover:bg-[#222824]'
                }`}
              >
                {item.date.slice(5)} ({item.presentCount}/{item.totalCount})
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <TableSkeleton rows={7} />
      ) : viewMode === 'session' ? (
        <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
          <div className="px-5 py-2.5 bg-[#F5F3EE] dark:bg-[#161A17] border-b border-[#DFDCD2] dark:border-[#2C342F] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono font-semibold">
              <span className="text-[#1A231E] dark:text-stone-200">
                Squad: {sessionStats.total}
              </span>
              <span className="text-[#155E3A] dark:text-emerald-400">
                Present: {sessionStats.present}
              </span>
              <span className="text-[#92400E] dark:text-amber-400">
                Excused: {sessionStats.excused}
              </span>
              <span className="text-[#991B1B] dark:text-red-400">
                Absent: {sessionStats.absent}
              </span>
              {sessionStats.unmarked > 0 && (
                <span className="text-[#6B746E]">Unmarked: {sessionStats.unmarked}</span>
              )}
            </div>
            <span className="text-[11px] font-mono text-[#5B645E] dark:text-stone-400">
              Atomic SQLite write + auto-synced .xlsx
            </span>
          </div>

          {filteredRoster.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#5B645E] dark:text-stone-400">
              No cricketers match your current squad or search filter.
            </div>
          ) : (
            <div className="divide-y divide-[#ECE9E0] dark:divide-[#262D29]">
              {filteredRoster.map((row) => {
                const staged = pendingDrafts[`${row.id}:${selectedDate}`];
                const effectiveStatus =
                  staged?.status ??
                  (pendingClearDates.includes(selectedDate) ? null : row.status);

                return (
                  <div
                    key={row.id}
                    className="px-4 sm:px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#F5F3EE] dark:hover:bg-[#222824]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectPlayerHeatmap(row.id)}
                          className="text-sm font-bold text-[#1A231E] dark:text-[#EAE7DF] hover:text-[#1B4332] dark:hover:text-emerald-400 hover:underline cursor-pointer text-left"
                        >
                          {row.name}
                        </button>
                        <span className="rounded-[2px] border border-[#DFDCD2] dark:border-[#343C37] bg-[#F5F3EE] dark:bg-[#141715] px-1.5 py-0.5 text-[11px] font-mono text-[#4D5851] dark:text-stone-300">
                          {row.roll_number}
                        </span>
                        <span className="rounded-[2px] border border-[#9BBAA6] dark:border-[#2C543E] bg-[#EEF5F0] dark:bg-[#17281F] px-1.5 py-0.5 text-[11px] font-semibold text-[#155E3A] dark:text-emerald-300">
                          {row.team_wing}
                        </span>
                        {(row.is_archived || row.deleted_at) && (
                          <span className="rounded-[2px] border border-[#C8C3B6] bg-[#EFECE4] dark:bg-[#252C28] px-1.5 py-0.5 text-[10px] font-mono text-[#5B645E]">
                            {row.deleted_at ? 'Historical' : 'Archived'}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#5B645E] dark:text-stone-400">
                        {row.position_role} | {row.department} ({row.year})
                        {row.marked_by && (
                          <span className="ml-2 text-[#6B746E]">
                            | Marked by {row.marked_by}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                      <input
                        key={`${selectedDate}-${row.id}-${row.notes ?? ''}`}
                        type="text"
                        defaultValue={row.notes ?? ''}
                        disabled={!admin}
                        placeholder={admin ? 'Coach note (e.g. Lab)...' : 'No note'}
                        onBlur={(e) => {
                          const val = e.target.value.trim() || null;
                          if (val !== (row.notes ?? null) && effectiveStatus) {
                            void handleSingleMark(row, effectiveStatus, val);
                          }
                        }}
                        className="w-40 sm:w-44 rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-2.5 py-1 text-xs focus:outline-none focus:border-[#1B4332] disabled:opacity-60"
                      />

                      <div className="inline-flex rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] p-0.5">
                        {(['Present', 'Absent', 'Excused'] as AttendanceStatus[]).map((st) => {
                          const active = effectiveStatus === st;
                          const activeClass =
                            st === 'Present'
                              ? 'bg-[#1B4332] text-white'
                              : st === 'Absent'
                                ? 'bg-[#991B1B] text-white'
                                : 'bg-[#92400E] text-white';

                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => void handleSingleMark(row, st)}
                              className={`rounded-[2px] px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                active
                                  ? activeClass
                                  : 'text-[#4D5851] dark:text-stone-300 hover:bg-[#EAE6DC] dark:hover:bg-[#252C28]'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
          <div className="px-5 py-2.5 bg-[#F5F3EE] dark:bg-[#161A17] border-b border-[#DFDCD2] dark:border-[#2C342F] flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#1A231E] dark:text-stone-200">
              10-Day Attendance Matrix (Click any cell to cycle P / A / E)
            </p>
            <div className="flex items-center gap-3 text-[11px] font-mono text-[#5B645E] dark:text-stone-400">
              <span>P = Present</span>
              <span>A = Absent</span>
              <span>E = Excused</span>
            </div>
          </div>

          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DFDCD2] dark:border-[#2C342F] text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 bg-[#F5F3EE] dark:bg-[#161A17]">
                  <th className="sticky left-0 z-10 bg-[#F5F3EE] dark:bg-[#161A17] px-4 py-2.5 min-w-[210px] border-r border-[#DFDCD2] dark:border-[#2C342F]">
                    Cricketer
                  </th>
                  {matrixDates.map((d) => {
                    const obj = new Date(`${d}T00:00:00`);
                    const dayShort = obj.toLocaleDateString('en-US', { weekday: 'short' });
                    return (
                      <th key={d} className="px-2 py-2 text-center min-w-[60px]">
                        <div className="font-mono text-[#1A231E] dark:text-stone-200">
                          {d.slice(5)}
                        </div>
                        <div className="text-[10px] font-normal text-[#6B746E]">{dayShort}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE9E0] dark:divide-[#262D29] text-sm">
                {filteredMatrixPlayers.map((player) => (
                  <tr
                    key={player.id}
                    className="hover:bg-[#F5F3EE] dark:hover:bg-[#222824]"
                  >
                    <td className="sticky left-0 z-10 bg-[#FCFBF7] dark:bg-[#1B201D] px-4 py-2 border-r border-[#DFDCD2] dark:border-[#2C342F]">
                      <button
                        type="button"
                        onClick={() => onSelectPlayerHeatmap(player.id)}
                        className="font-semibold text-[#1A231E] dark:text-[#EAE7DF] hover:text-[#1B4332] hover:underline text-left truncate block max-w-[190px] cursor-pointer"
                      >
                        {player.name}
                      </button>
                      <span className="text-[11px] font-mono text-[#5B645E] dark:text-stone-400">
                        {player.roll_number} | {player.team_wing}
                      </span>
                    </td>

                    {matrixDates.map((d) => {
                      const key = `${player.id}:${d}`;
                      const status =
                        pendingDrafts[key]?.status ??
                        (pendingClearDates.includes(d) ? null : matrixMap.get(key) ?? null);
                      const badge =
                        status === 'Present'
                          ? 'bg-[#1B4332] text-white'
                          : status === 'Absent'
                            ? 'bg-[#991B1B] text-white'
                            : status === 'Excused'
                              ? 'bg-[#92400E] text-white'
                              : 'bg-[#EFECE4] dark:bg-[#252C28] text-[#6B746E] hover:bg-[#E4DFD3]';

                      return (
                        <td key={d} className="px-1.5 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => void handleMatrixCellClick(player, d)}
                            title={`${player.name} on ${d}: ${status ?? 'Unmarked'}`}
                            className={`h-7 w-10 rounded-[2px] text-xs font-bold font-mono cursor-pointer ${badge}`}
                          >
                            {status ? status[0] : '-'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {clearDateDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141715]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-attendance-title"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#C93B3B] bg-[#FCFBF7] dark:bg-[#1B201D] p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#991B1B] dark:text-red-400">
              Clear one day
            </p>
            <h3
              id="clear-attendance-title"
              className="mt-1 text-base font-bold text-[#1A231E] dark:text-[#EAE7DF]"
            >
              Clear attendance for {selectedDate}?
            </h3>
            <p className="mt-1.5 text-xs text-[#4D5851] dark:text-stone-400 leading-relaxed">
              Clearing this date will be staged with your other changes. Any marks already staged
              for this date will be removed; you can add new marks before submitting. Players and
              session details will remain unchanged.
            </p>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearDateDialogOpen(false)}
                disabled={saving}
                className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] px-3.5 py-1.5 text-sm font-medium text-[#4D5851] dark:text-stone-300 hover:bg-[#EFECE4] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleClearSelectedDate()}
                disabled={saving}
                className="rounded-[3px] bg-[#991B1B] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#7F1D1D] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Clearing...' : 'Confirm Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
