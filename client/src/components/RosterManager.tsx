import { useMemo, useState } from 'react';
import { api } from '../api';
import type { AdminUser, Player } from '../types';
import { PlayerModal } from './PlayerModal';
import { TableSkeleton } from './Skeletons';
import { useToast } from './Toast';

interface RosterManagerProps {
  players: Player[];
  wings: string[];
  selectedWing: string;
  includeArchived: boolean;
  onToggleArchived: (val: boolean) => void;
  loading: boolean;
  admin: AdminUser | null;
  onRequireAuth: () => void;
  onRefresh: () => Promise<void>;
  onSelectPlayerHeatmap: (playerId: number) => void;
}

export function RosterManager({
  players,
  wings,
  selectedWing,
  includeArchived,
  onToggleArchived,
  loading,
  admin,
  onRequireAuth,
  onRefresh,
  onSelectPlayerHeatmap,
}: RosterManagerProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Player | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (selectedWing !== 'All' && p.team_wing !== selectedWing) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.roll_number.toLowerCase().includes(q) ||
        p.position_role.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q)
      );
    });
  }, [players, selectedWing, search]);

  const handleOpenAdd = () => {
    if (!admin) {
      onRequireAuth();
      return;
    }
    setEditingPlayer(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (player: Player) => {
    if (!admin) {
      onRequireAuth();
      return;
    }
    setEditingPlayer(player);
    setModalOpen(true);
  };

  const handleSavePlayer = async (payload: {
    roll_number: string;
    name: string;
    position_role: string;
    department: string;
    year: string;
    team_wing: string;
  }) => {
    if (editingPlayer) {
      await api.updatePlayer(editingPlayer.id, payload);
      showToast('Cricketer profile updated', 'success', payload.name);
    } else {
      await api.createPlayer(payload);
      showToast('Cricketer added to HITK squad', 'success', payload.name);
    }
    await onRefresh();
  };

  const handleToggleArchive = async (player: Player) => {
    if (!admin) {
      onRequireAuth();
      return;
    }
    setBusyId(player.id);
    try {
      const nextArchived = !player.is_archived;
      await api.updatePlayer(player.id, { is_archived: nextArchived });
      showToast(
        nextArchived ? 'Player archived' : 'Player restored to active squad',
        'success',
        'Historical attendance records remain intact.'
      );
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const res = await api.deletePlayer(deleteTarget.id);
      showToast(
        `${deleteTarget.name} removed from roster`,
        'success',
        res.action === 'soft_deleted'
          ? `${res.preservedLogsCount} historical attendance records safely preserved.`
          : 'No attendance history existed; record removed.'
      );
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, roll no., role, dept..."
            className="flex-1 min-w-[210px] max-w-sm rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-1.5 text-sm focus:outline-none focus:border-[#1B4332]"
          />

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4D5851] dark:text-stone-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => onToggleArchived(e.target.checked)}
              className="h-4 w-4 accent-[#1B4332]"
            />
            Show Archived
          </label>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="rounded-[3px] bg-[#1B4332] px-4 py-1.5 text-sm font-semibold text-[#FCFBF7] hover:bg-[#143326] cursor-pointer"
        >
          + Add Cricketer
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={7} />
      ) : (
        <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DFDCD2] dark:border-[#2C342F] bg-[#F5F3EE] dark:bg-[#161A17] text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400">
                  <th className="px-5 py-3">Cricketer</th>
                  <th className="px-4 py-3">Squad & Role</th>
                  <th className="px-4 py-3">Attendance</th>
                  <th className="px-4 py-3">Streaks</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE9E0] dark:divide-[#262D29] text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-10 text-center text-[#5B645E] dark:text-stone-400"
                    >
                      No cricketers found matching the current filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => (
                    <tr
                      key={p.id}
                      className={`hover:bg-[#F5F3EE] dark:hover:bg-[#222824] ${
                        p.is_archived ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#1A231E] dark:text-[#EAE7DF]">
                            {p.name}
                          </span>
                          {p.is_archived && (
                            <span className="rounded-[2px] border border-[#C8C3B6] bg-[#EFECE4] dark:bg-[#252C28] px-1.5 py-0.5 text-[10px] font-mono text-[#5B645E] dark:text-stone-300">
                              Archived
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-[#5B645E] dark:text-stone-400 mt-0.5">
                          {p.roll_number} | {p.department} ({p.year})
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <span className="inline-block rounded-[2px] border border-[#9BBAA6] dark:border-[#2C543E] bg-[#EEF5F0] dark:bg-[#17281F] px-2 py-0.5 text-xs font-semibold text-[#155E3A] dark:text-emerald-300">
                          {p.team_wing}
                        </span>
                        <p className="mt-1 text-xs text-[#4D5851] dark:text-stone-400">
                          {p.position_role}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#1A231E] dark:text-[#EAE7DF]">
                            {p.stats.attendancePct.toFixed(1)}%
                          </span>
                          <span className="text-xs font-mono text-[#6B746E]">
                            ({p.stats.presentCount}/{p.stats.totalSessions})
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-24 bg-[#ECEAE2] dark:bg-[#252C28]">
                          <div
                            className="h-full bg-[#1B4332] dark:bg-[#2EA043]"
                            style={{ width: `${Math.min(100, p.stats.attendancePct)}%` }}
                          />
                        </div>
                      </td>

                      <td className="px-4 py-3 font-mono text-xs">
                        <span className="font-bold text-[#155E3A] dark:text-emerald-400">
                          {p.stats.currentStreak}d
                        </span>
                        <span className="text-[#6B746E]"> / {p.stats.maxStreak}d max</span>
                      </td>

                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => onSelectPlayerHeatmap(p.id)}
                            className="rounded-[2px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-2.5 py-1 text-[#1A231E] dark:text-stone-200 hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
                          >
                            Heatmap
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEdit(p)}
                            disabled={busyId === p.id}
                            className="rounded-[2px] border border-[#C8C3B6] dark:border-[#3A433D] px-2.5 py-1 text-[#4D5851] dark:text-stone-300 hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleToggleArchive(p)}
                            disabled={busyId === p.id}
                            className="rounded-[2px] border border-[#C8C3B6] dark:border-[#3A433D] px-2.5 py-1 text-[#92400E] dark:text-amber-300 hover:bg-[#FDF7E7] dark:hover:bg-[#2B2312] cursor-pointer"
                          >
                            {p.is_archived ? 'Restore' : 'Archive'}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (!admin) {
                                onRequireAuth();
                                return;
                              }
                              setDeleteTarget(p);
                            }}
                            disabled={busyId === p.id}
                            className="rounded-[2px] border border-[#DDA8A8] dark:border-[#6E2B2B] px-2.5 py-1 text-[#991B1B] dark:text-red-300 hover:bg-[#FDF2F2] dark:hover:bg-[#2C1818] cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <PlayerModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        editingPlayer={editingPlayer}
        availableWings={wings}
        onSubmit={handleSavePlayer}
      />

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141715]/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#C93B3B] bg-[#FCFBF7] dark:bg-[#1B201D] p-5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#991B1B] dark:text-red-400">
              Confirm Removal
            </p>
            <h3 className="mt-1 text-base font-bold text-[#1A231E] dark:text-[#EAE7DF]">
              Remove {deleteTarget.name}?
            </h3>
            <p className="mt-1.5 text-xs text-[#4D5851] dark:text-stone-400 leading-relaxed">
              {deleteTarget.stats.totalSessions > 0
                ? `This cricketer has ${deleteTarget.stats.totalSessions} recorded sessions. Deleting removes them from active rosters while preserving all historical attendance logs and Excel records under strict foreign-key integrity.`
                : 'This cricketer has zero recorded sessions and will be permanently removed.'}
            </p>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] px-3.5 py-1.5 text-sm font-medium text-[#4D5851] dark:text-stone-300 hover:bg-[#EFECE4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={busyId === deleteTarget.id}
                className="rounded-[3px] bg-[#991B1B] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#7F1D1D] disabled:opacity-50 cursor-pointer"
              >
                {busyId === deleteTarget.id ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
