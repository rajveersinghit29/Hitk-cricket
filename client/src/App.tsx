import { useCallback, useEffect, useState } from 'react';
import { api, setStoredToken } from './api';
import { AdminAuthModal } from './components/AdminAuthModal';
import { AttendanceBoard } from './components/AttendanceBoard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeatmapDashboard } from './components/HeatmapDashboard';
import { RosterManager } from './components/RosterManager';
import { ToastProvider, useToast } from './components/Toast';
import type { AdminUser, HealthInfo, Player } from './types';

type TabKey = 'attendance' | 'roster' | 'heatmap';

function TrackerApp() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabKey>('attendance');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('hitk_cricket_theme') === 'dark';
  });

  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [players, setPlayers] = useState<Player[]>([]);
  const [wings, setWings] = useState<string[]>([]);
  const [selectedWing, setSelectedWing] = useState<string>('All');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [playersLoading, setPlayersLoading] = useState(true);
  const [selectedHeatmapPlayerId, setSelectedHeatmapPlayerId] = useState<number | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('hitk_cricket_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('hitk_cricket_theme', 'light');
    }
  }, [darkMode]);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.getHealth();
      setHealth(h);
    } catch {
      // non-fatal
    }
  }, []);

  const refreshPlayers = useCallback(async () => {
    setPlayersLoading(true);
    try {
      const res = await api.getPlayers({ includeArchived });
      setPlayers(res.players);
      setWings(res.wings);
      setSelectedHeatmapPlayerId((prev) =>
        prev && res.players.some((p) => p.id === prev)
          ? prev
          : res.players[0]?.id ?? null
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load cricket squad roster',
        'error'
      );
    } finally {
      setPlayersLoading(false);
    }
  }, [includeArchived, showToast]);

  useEffect(() => {
    api
      .getMe()
      .then((res) => {
        if (res.authenticated && res.admin) {
          setAdmin(res.admin);
        } else {
          setStoredToken(null);
        }
      })
      .catch(() => undefined);

    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    void refreshPlayers();
  }, [refreshPlayers]);

  const handleOpenHeatmap = (playerId: number) => {
    setSelectedHeatmapPlayerId(playerId);
    setActiveTab('heatmap');
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const url = api.downloadExcelUrl({ wing: selectedWing });
      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to generate Excel workbook');

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename =
        match?.[1] ||
        `HITK_Cricket_Attendance_${new Date().toISOString().slice(0, 10)}.xlsx`;

      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);

      showToast('Excel register downloaded', 'success', filename);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Excel export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F3EE] dark:bg-[#141715] text-[#1A231E] dark:text-[#EAE7DF]">
      <header className="sticky top-0 z-30 border-b border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-[3px] bg-[#1B4332] text-[#FCFBF7] flex items-center justify-center font-mono text-xs font-bold border border-[#143326]">
              XI
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#1A231E] dark:text-white">
                  HITK Cricket Club | Attendance Register
                </h1>
                {health && (
                  <span
                    title={`Engine: ${health.engine}, Foreign Keys ${health.foreignKeys ? 'ON' : 'OFF'}`}
                    className="hidden md:inline-block rounded-[2px] bg-[#F5F3EE] dark:bg-[#141715] border border-[#D8D4CA] dark:border-[#343C37] px-2 py-0.5 text-[11px] font-mono text-[#4D5851] dark:text-stone-300"
                  >
                    {health.engine === 'turso-libsql' ? 'Turso Cloud' : 'SQLite'}: {health.counts.totalLogs} logs
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5B645E] dark:text-stone-400">
                Heritage Institute of Technology, Kolkata
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedWing}
              onChange={(e) => setSelectedWing(e.target.value)}
              aria-label="Filter by Cricket Squad"
              className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-1.5 text-xs font-semibold text-[#1A231E] dark:text-stone-200 focus:outline-none focus:border-[#1B4332] cursor-pointer"
            >
              <option value="All">All Cricket Squads</option>
              {wings.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={exporting}
              className="rounded-[3px] bg-[#1B4332] hover:bg-[#143326] px-3.5 py-1.5 text-xs font-semibold text-[#FCFBF7] disabled:opacity-50 cursor-pointer"
            >
              {exporting ? 'Exporting...' : 'Download .xlsx'}
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className={`rounded-[3px] px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                admin
                  ? 'border-[#9BBAA6] dark:border-[#2C543E] bg-[#EEF5F0] dark:bg-[#17281F] text-[#155E3A] dark:text-emerald-300'
                  : 'border-[#C8C3B6] dark:border-[#3A433D] bg-[#FCFBF7] dark:bg-[#141715] text-[#1A231E] dark:text-stone-200 hover:bg-[#EFECE4]'
              }`}
            >
              {admin ? (
                <span className="max-w-[150px] truncate block">{admin.name}</span>
              ) : (
                <span>Admin Login</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#FCFBF7] dark:bg-[#141715] px-2.5 py-1.5 text-xs font-mono font-semibold text-[#4D5851] dark:text-stone-300 hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
            >
              {darkMode ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE9E0] dark:border-[#2C342F]">
          <nav className="flex items-center gap-1 overflow-x-auto custom-scrollbar">
            {[
              { id: 'attendance' as const, label: 'Attendance Register' },
              { id: 'roster' as const, label: 'Cricket Squad' },
              { id: 'heatmap' as const, label: 'Player Heatmap' },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#1B4332] dark:border-emerald-400 text-[#155E3A] dark:text-emerald-300'
                      : 'border-transparent text-[#5B645E] dark:text-stone-400 hover:text-[#1A231E] dark:hover:text-stone-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {health?.autoExcel?.lastSyncedAt && (
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-[#5B645E] dark:text-stone-400 py-1.5">
              <span className="text-[#155E3A] dark:text-emerald-400 font-semibold">
                Auto-Synced Excel:
              </span>
              <code className="text-[#1A231E] dark:text-stone-200 bg-[#F5F3EE] dark:bg-[#141715] px-1.5 py-0.5 rounded-[2px] border border-[#DFDCD2] dark:border-[#343C37]">
                {health.autoExcel.filename}
              </code>
              <span>
                ({new Date(health.autoExcel.lastSyncedAt).toLocaleTimeString('en-IN')})
              </span>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {health && (
          <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="text-[#4D5851] dark:text-stone-300 min-w-0">
              {health.autoExcel ? (
                <>
                  <span>Standalone Date-Wise Excel Register auto-synced on server: </span>
                  <code className="font-mono text-[11px] bg-[#F5F3EE] dark:bg-[#141715] px-1.5 py-0.5 rounded-[2px] border border-[#DFDCD2] dark:border-[#343C37] text-[#1A231E] dark:text-stone-100">
                    server/data/exports/{health.autoExcel.filename}
                  </code>
                </>
              ) : (
                <span>
                  Connected to Turso Cloud SQLite. Date-Wise Excel Register (.xlsx) compiles dynamically on download.
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="text-[#1B4332] dark:text-emerald-400 font-semibold hover:underline shrink-0 text-left sm:text-right cursor-pointer"
            >
              Download Current Copy (.xlsx)
            </button>
          </div>
        )}

        {activeTab === 'attendance' && (
          <AttendanceBoard
            selectedWing={selectedWing}
            admin={admin}
            onRequireAuth={() => setAuthModalOpen(true)}
            onSelectPlayerHeatmap={handleOpenHeatmap}
            onDataMutated={() => {
              void refreshPlayers();
              void refreshHealth();
            }}
          />
        )}

        {activeTab === 'roster' && (
          <RosterManager
            players={players}
            wings={wings}
            selectedWing={selectedWing}
            includeArchived={includeArchived}
            onToggleArchived={setIncludeArchived}
            loading={playersLoading}
            admin={admin}
            onRequireAuth={() => setAuthModalOpen(true)}
            onRefresh={async () => {
              await refreshPlayers();
              await refreshHealth();
            }}
            onSelectPlayerHeatmap={handleOpenHeatmap}
          />
        )}

        {activeTab === 'heatmap' && (
          <HeatmapDashboard
            players={
              selectedWing === 'All'
                ? players
                : players.filter((p) => p.team_wing === selectedWing)
            }
            selectedPlayerId={selectedHeatmapPlayerId}
            onSelectPlayer={setSelectedHeatmapPlayerId}
          />
        )}
      </main>

      <footer className="border-t border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] py-3.5 px-4 sm:px-6 text-center text-xs text-[#5B645E] dark:text-stone-400">
        Heritage Institute of Technology, Kolkata | Cricket Club Attendance Register | SQLite ACID + Auto-Synced .xlsx
      </footer>

      <AdminAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        currentAdmin={admin}
        onAuthenticated={(token, authedAdmin) => {
          setStoredToken(token);
          setAdmin(authedAdmin);
        }}
        onLogout={() => {
          setStoredToken(null);
          setAdmin(null);
          showToast('Admin session locked', 'info');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <TrackerApp />
      </ToastProvider>
    </ErrorBoundary>
  );
}
