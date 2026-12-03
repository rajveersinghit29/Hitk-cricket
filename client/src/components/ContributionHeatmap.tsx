import { useMemo, useState } from 'react';
import type { HeatmapLogPoint, Player, PlayerStats } from '../types';

interface ContributionHeatmapProps {
  player: Player;
  stats: PlayerStats;
  logs: HeatmapLogPoint[];
}

interface DayCell {
  dateStr: string;
  dateObj: Date;
  log: HeatmapLogPoint | null;
  streakIntensity: boolean;
  isFuture: boolean;
}

function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function ContributionHeatmap({ player, stats, logs }: ContributionHeatmapProps) {
  const [rangeWeeks, setRangeWeeks] = useState<52 | 26>(52);
  const [hoveredCell, setHoveredCell] = useState<{
    cell: DayCell;
    x: number;
    y: number;
  } | null>(null);

  const { weeks, monthLabels, recentLogs } = useMemo(() => {
    const logMap = new Map<string, HeatmapLogPoint>();
    const streakDaySet = new Set<string>();
    let consecutive = 0;

    for (const entry of logs) {
      logMap.set(entry.date, entry);
      if (entry.status === 'Present') {
        consecutive++;
        if (consecutive >= 4) {
          streakDaySet.add(entry.date);
        }
      } else if (entry.status === 'Absent') {
        consecutive = 0;
      }
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const endSaturday = new Date(today);
    endSaturday.setDate(today.getDate() + (6 - today.getDay()));

    const totalDays = rangeWeeks * 7;
    const startSunday = new Date(endSaturday);
    startSunday.setDate(endSaturday.getDate() - (totalDays - 1));

    const columns: DayCell[][] = [];
    const labels: Array<{ colIndex: number; label: string }> = [];
    let lastMonth = -1;

    for (let w = 0; w < rangeWeeks; w++) {
      const weekCells: DayCell[] = [];
      for (let d = 0; d < 7; d++) {
        const cellDate = new Date(startSunday);
        cellDate.setDate(startSunday.getDate() + w * 7 + d);
        const dateStr = toISODate(cellDate);
        const isFuture = cellDate.getTime() > today.getTime();

        if (d === 0 && cellDate.getMonth() !== lastMonth && !isFuture) {
          lastMonth = cellDate.getMonth();
          labels.push({
            colIndex: w,
            label: cellDate.toLocaleDateString('en-US', { month: 'short' }),
          });
        }

        weekCells.push({
          dateStr,
          dateObj: cellDate,
          log: logMap.get(dateStr) ?? null,
          streakIntensity: streakDaySet.has(dateStr),
          isFuture,
        });
      }
      columns.push(weekCells);
    }

    return {
      weeks: columns,
      monthLabels: labels,
      recentLogs: [...logs].reverse().slice(0, 12),
    };
  }, [logs, rangeWeeks]);

  const getCellStyle = (cell: DayCell) => {
    if (cell.isFuture) {
      return 'bg-transparent border border-dashed border-[#D8D4CA] dark:border-[#2C342F] opacity-40';
    }
    if (!cell.log) {
      return 'bg-[#ECEAE2] border border-[#DFDCD2] dark:bg-[#222824] dark:border-[#2E3631] hover:outline hover:outline-1 hover:outline-[#6B746E]';
    }
    if (cell.log.status === 'Present') {
      return cell.streakIntensity
        ? 'bg-[#155E3A] dark:bg-[#2EA043] hover:outline hover:outline-1 hover:outline-[#1A231E]'
        : 'bg-[#2DA44E] dark:bg-[#238636] hover:outline hover:outline-1 hover:outline-[#1A231E]';
    }
    if (cell.log.status === 'Excused') {
      return 'bg-[#E5B84B] border border-[#C6972C] dark:bg-[#9E7B22] dark:border-[#C6972C] hover:outline hover:outline-1 hover:outline-[#785912]';
    }
    return 'bg-[#DF9A9A] border border-[#C26A6A] dark:bg-[#7A2B2B] dark:border-[#A84242] hover:outline hover:outline-1 hover:outline-[#991B1B]';
  };

  return (
    <div className="space-y-5">
      {/* Unified Ledger Summary Strip (Not separate floating cards) */}
      <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DFDCD2] dark:divide-[#2C342F]">
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400">
            Attendance Rate
          </p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#1A231E] dark:text-[#EAE7DF] font-mono">
              {stats.attendancePct.toFixed(1)}%
            </span>
            <span className="text-xs font-mono text-[#5B645E] dark:text-stone-400">
              ({stats.presentCount}/{stats.totalSessions})
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full bg-[#ECEAE2] dark:bg-[#252C28]">
            <div
              className="h-full bg-[#1B4332] dark:bg-[#2EA043]"
              style={{ width: `${Math.min(100, stats.attendancePct)}%` }}
            />
          </div>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400">
            Current Streak
          </p>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-[#1A231E] dark:text-[#EAE7DF] font-mono">
              {stats.currentStreak}
            </span>
            <span className="text-xs text-[#5B645E] dark:text-stone-400">
              {stats.currentStreak === 1 ? 'session' : 'sessions'}
            </span>
          </div>
          <p className="mt-2 text-xs font-mono text-[#5B645E] dark:text-stone-400 truncate">
            {stats.lastPresentDate
              ? `Last present: ${stats.lastPresentDate}`
              : 'No attendance yet'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400">
            Max Streak
          </p>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-[#1A231E] dark:text-[#EAE7DF] font-mono">
              {stats.maxStreak}
            </span>
            <span className="text-xs text-[#5B645E] dark:text-stone-400">best run</span>
          </div>
          <p className="mt-2 text-xs text-[#5B645E] dark:text-stone-400">
            Consecutive active sessions
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400">
            Session Tally
          </p>
          <div className="mt-2 flex items-center gap-3 text-sm font-mono font-bold">
            <span className="text-[#155E3A] dark:text-[#2EA043]">{stats.presentCount}P</span>
            <span className="text-[#92400E] dark:text-amber-400">{stats.excusedCount}E</span>
            <span className="text-[#991B1B] dark:text-red-400">{stats.absentCount}A</span>
          </div>
          <p className="mt-2 text-xs text-[#5B645E] dark:text-stone-400">
            {player.team_wing} | {player.department}
          </p>
        </div>
      </div>

      {/* Heatmap Matrix */}
      <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] p-5 relative">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-sm font-bold text-[#1A231E] dark:text-[#EAE7DF]">
              {stats.presentCount} net & match sessions attended in the past{' '}
              {rangeWeeks === 52 ? 'year' : 'semester'}
            </h3>
            <p className="text-xs text-[#5B645E] dark:text-stone-400 mt-0.5">
              Hover any square to inspect date, session title, coach note, and streak standing.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-[3px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#F5F3EE] dark:bg-[#141715] p-1 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setRangeWeeks(52)}
              className={`rounded-[2px] px-3 py-1 text-xs font-semibold cursor-pointer ${
                rangeWeeks === 52
                  ? 'bg-[#FCFBF7] dark:bg-[#222824] text-[#1A231E] dark:text-white border border-[#C8C3B6] dark:border-[#3A433D]'
                  : 'text-[#5B645E] dark:text-stone-400'
              }`}
            >
              52 Weeks
            </button>
            <button
              type="button"
              onClick={() => setRangeWeeks(26)}
              className={`rounded-[2px] px-3 py-1 text-xs font-semibold cursor-pointer ${
                rangeWeeks === 26
                  ? 'bg-[#FCFBF7] dark:bg-[#222824] text-[#1A231E] dark:text-white border border-[#C8C3B6] dark:border-[#3A433D]'
                  : 'text-[#5B645E] dark:text-stone-400'
              }`}
            >
              Semester (26W)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto custom-scrollbar pb-2">
          <div className="inline-block min-w-full">
            <div className="flex ml-9 mb-1.5 relative h-4 text-[11px] font-mono text-[#5B645E] dark:text-stone-400">
              {monthLabels.map((m, idx) => (
                <span
                  key={`${m.label}-${idx}`}
                  style={{ left: `${m.colIndex * 16}px` }}
                  className="absolute"
                >
                  {m.label}
                </span>
              ))}
            </div>

            <div className="flex gap-2">
              <div className="grid grid-rows-7 gap-[3px] text-[10px] font-mono text-[#6B746E] dark:text-stone-500 pr-1 pt-0.5 select-none">
                <span className="h-[13px] leading-[13px]" />
                <span className="h-[13px] leading-[13px]">Mon</span>
                <span className="h-[13px] leading-[13px]" />
                <span className="h-[13px] leading-[13px]">Wed</span>
                <span className="h-[13px] leading-[13px]" />
                <span className="h-[13px] leading-[13px]">Fri</span>
                <span className="h-[13px] leading-[13px]" />
              </div>

              <div className="flex gap-[3px]">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                    {week.map((cell) => (
                      <button
                        key={cell.dateStr}
                        type="button"
                        aria-label={`${cell.dateStr}: ${cell.log?.status ?? 'Unrecorded'}`}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHoveredCell({
                            cell,
                            x: rect.left + rect.width / 2,
                            y: rect.top,
                          });
                        }}
                        onFocus={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHoveredCell({
                            cell,
                            x: rect.left + rect.width / 2,
                            y: rect.top,
                          });
                        }}
                        onMouseLeave={() => setHoveredCell(null)}
                        onBlur={() => setHoveredCell(null)}
                        className={`h-[13px] w-[13px] rounded-[2px] focus:outline-none ${getCellStyle(
                          cell
                        )}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="mt-4 pt-3 border-t border-[#ECE9E0] dark:border-[#2C342F] flex flex-wrap items-center justify-between gap-3 text-xs text-[#5B645E] dark:text-stone-400">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] bg-[#ECEAE2] border border-[#DFDCD2] dark:bg-[#222824] dark:border-[#2E3631]" />
              Unrecorded
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] bg-[#DF9A9A] border border-[#C26A6A] dark:bg-[#7A2B2B]" />
              Absent
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] bg-[#E5B84B] border border-[#C6972C] dark:bg-[#9E7B22]" />
              Excused
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] bg-[#2DA44E] dark:bg-[#238636]" />
              Present
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-[2px] bg-[#155E3A] dark:bg-[#2EA043]" />
              4+ Day Streak
            </span>
          </div>
          <span className="font-mono text-[11px]">
            Roll #{player.roll_number} | {player.position_role}
          </span>
        </div>
      </div>

      {/* Tooltip */}
      {hoveredCell && (
        <div
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-full pb-2"
          style={{
            left: Math.min(Math.max(hoveredCell.x, 140), window.innerWidth - 140),
            top: Math.max(hoveredCell.y - 4, 110),
          }}
        >
          <div className="w-64 rounded-[3px] border border-[#343C37] bg-[#1A231E] text-[#FCFBF7] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-semibold">
                {hoveredCell.cell.dateObj.toLocaleDateString('en-IN', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-mono font-bold uppercase ${
                  hoveredCell.cell.log?.status === 'Present'
                    ? 'bg-[#155E3A] text-white'
                    : hoveredCell.cell.log?.status === 'Excused'
                      ? 'bg-[#92400E] text-white'
                      : hoveredCell.cell.log?.status === 'Absent'
                        ? 'bg-[#991B1B] text-white'
                        : 'bg-[#343C37] text-stone-200'
                }`}
              >
                {hoveredCell.cell.isFuture
                  ? 'Upcoming'
                  : hoveredCell.cell.log?.status ?? 'No Session'}
              </span>
            </div>

            {hoveredCell.cell.log ? (
              <div className="mt-2 space-y-1 text-[11px] text-stone-300">
                <p className="font-semibold text-white truncate">
                  {hoveredCell.cell.log.sessionTitle ?? 'Regular Net Session'}
                </p>
                {hoveredCell.cell.log.venue && (
                  <p className="text-stone-400">{hoveredCell.cell.log.venue}</p>
                )}
                {hoveredCell.cell.log.notes && (
                  <p className="text-amber-300">Note: {hoveredCell.cell.log.notes}</p>
                )}
                <p className="text-[10px] text-stone-400 pt-1 border-t border-stone-700">
                  Marked by {hoveredCell.cell.log.markedBy}
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-[11px] text-stone-400">
                No cricket session recorded on this date.
              </p>
            )}

            <div className="mt-2 pt-1.5 border-t border-stone-700 flex items-center justify-between text-[10px] text-stone-300 font-mono">
              <span>
                Streak: {stats.currentStreak}d (Max {stats.maxStreak}d)
              </span>
              <span>{stats.attendancePct.toFixed(1)}%</span>
            </div>
          </div>
        </div>
      )}

      {/* Recent Recorded Sessions */}
      <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
        <div className="px-5 py-3 border-b border-[#DFDCD2] dark:border-[#2C342F] bg-[#F5F3EE] dark:bg-[#161A17] flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#1A231E] dark:text-[#EAE7DF]">
            Recent Recorded Sessions
          </h4>
          <span className="text-xs font-mono text-[#5B645E] dark:text-stone-400">
            Latest {recentLogs.length} entries
          </span>
        </div>
        {recentLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5B645E] dark:text-stone-400">
            No attendance logs recorded for {player.name} yet.
          </div>
        ) : (
          <div className="divide-y divide-[#ECE9E0] dark:divide-[#262D29]">
            {recentLogs.map((entry) => (
              <div
                key={entry.date}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-[#5B645E] dark:text-stone-400">
                      {entry.date}
                    </span>
                    <span className="font-semibold text-[#1A231E] dark:text-[#EAE7DF] truncate">
                      {entry.sessionTitle ?? 'Net Practice Session'}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#5B645E] dark:text-stone-400">
                    {entry.venue && <span>{entry.venue}</span>}
                    <span>| Marked by {entry.markedBy}</span>
                    {entry.notes && (
                      <span className="text-[#92400E] dark:text-amber-400">
                        | Note: {entry.notes}
                      </span>
                    )}
                  </div>
                </div>
                <span
                  className={`self-start sm:self-center shrink-0 px-2.5 py-0.5 rounded-[2px] font-mono text-xs font-bold border ${
                    entry.status === 'Present'
                      ? 'bg-[#EEF5F0] text-[#155E3A] border-[#9BBAA6] dark:bg-[#17281F] dark:text-emerald-300 dark:border-[#2C543E]'
                      : entry.status === 'Excused'
                        ? 'bg-[#FDF7E7] text-[#92400E] border-[#DFC27D] dark:bg-[#2B2312] dark:text-amber-300 dark:border-[#6B531B]'
                        : 'bg-[#FDF2F2] text-[#991B1B] border-[#DDA8A8] dark:bg-[#2C1818] dark:text-red-300 dark:border-[#6E2B2B]'
                  }`}
                >
                  {entry.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
