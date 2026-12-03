import { useEffect, useState } from 'react';
import { api } from '../api';
import type { HeatmapLogPoint, Player, PlayerStats } from '../types';
import { ContributionHeatmap } from './ContributionHeatmap';
import { HeatmapSkeleton } from './Skeletons';
import { useToast } from './Toast';

interface HeatmapDashboardProps {
  players: Player[];
  selectedPlayerId: number | null;
  onSelectPlayer: (id: number) => void;
}

export function HeatmapDashboard({
  players,
  selectedPlayerId,
  onSelectPlayer,
}: HeatmapDashboardProps) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<{
    player: Player;
    stats: PlayerStats;
    logs: HeatmapLogPoint[];
  } | null>(null);

  const effectivePlayerId = selectedPlayerId ?? players[0]?.id ?? null;

  useEffect(() => {
    if (!effectivePlayerId) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getPlayerHeatmap(effectivePlayerId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(
            err instanceof Error ? err.message : 'Failed to load player heatmap',
            'error'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectivePlayerId, showToast]);

  const topStreakPlayers = [...players]
    .sort(
      (a, b) =>
        b.stats.currentStreak - a.stats.currentStreak ||
        b.stats.attendancePct - a.stats.attendancePct
    )
    .slice(0, 6);

  if (players.length === 0) {
    return (
      <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] p-10 text-center text-sm text-[#5B645E]">
        No cricketers registered yet. Add a player to inspect activity heatmaps.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <aside className="xl:col-span-4 space-y-4">
        <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] p-4">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 mb-2">
            Select Cricketer Profile
          </label>
          <select
            value={effectivePlayerId ?? ''}
            onChange={(e) => onSelectPlayer(Number(e.target.value))}
            className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm font-semibold text-[#1A231E] dark:text-[#EAE7DF] focus:outline-none focus:border-[#1B4332]"
          >
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.team_wing}, {p.roll_number})
              </option>
            ))}
          </select>

          {data && (
            <div className="mt-4 pt-3.5 border-t border-[#ECE9E0] dark:border-[#2C342F]">
              <p className="text-sm font-bold text-[#1A231E] dark:text-[#EAE7DF]">
                {data.player.name}
              </p>
              <p className="text-xs text-[#5B645E] dark:text-stone-400 mt-0.5">
                {data.player.position_role}
              </p>
              <p className="mt-1 text-[11px] font-mono text-[#1B4332] dark:text-emerald-400">
                {data.player.team_wing} | {data.player.department} | {data.player.year}
              </p>
            </div>
          )}
        </div>

        <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#DFDCD2] dark:border-[#2C342F] bg-[#F5F3EE] dark:bg-[#161A17] flex items-center justify-between">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#5B645E] dark:text-stone-400">
              Active Streak Leaders
            </h4>
            <span className="text-[11px] font-mono text-[#6B746E]">Streak / %</span>
          </div>

          <div className="divide-y divide-[#ECE9E0] dark:divide-[#262D29]">
            {topStreakPlayers.map((p, idx) => {
              const selected = p.id === effectivePlayerId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPlayer(p.id)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between text-left cursor-pointer ${
                    selected
                      ? 'bg-[#EEF5F0] dark:bg-[#17281F]'
                      : 'hover:bg-[#F5F3EE] dark:hover:bg-[#222824]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-xs font-mono font-semibold text-[#6B746E]">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1A231E] dark:text-[#EAE7DF] truncate">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-[#5B645E] dark:text-stone-400 truncate">
                        {p.team_wing}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono text-xs">
                    <span className="font-bold text-[#155E3A] dark:text-emerald-400">
                      {p.stats.currentStreak}d
                    </span>
                    <span className="text-[#6B746E]">
                      {p.stats.attendancePct.toFixed(0)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      <div className="xl:col-span-8">
        {loading || !data ? (
          <HeatmapSkeleton />
        ) : (
          <ContributionHeatmap
            player={data.player}
            stats={data.stats}
            logs={data.logs}
          />
        )}
      </div>
    </div>
  );
}
