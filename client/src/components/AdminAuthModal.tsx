import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { AdminUser, BackupEntry } from '../types';
import { useToast } from './Toast';

interface AdminAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentAdmin: AdminUser | null;
  onAuthenticated: (token: string, admin: AdminUser) => void;
  onLogout: () => void;
}

export function AdminAuthModal({
  isOpen,
  onClose,
  currentAdmin,
  onAuthenticated,
  onLogout,
}: AdminAuthModalProps) {
  const { showToast } = useToast();
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [selectedAdminId, setSelectedAdminId] = useState<number>(1);
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState<'security' | 'backups'>('security');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backupLoading, setBackupLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setPin('');
    if (!currentAdmin) {
      api
        .getAdmins()
        .then((res) => {
          setAdmins(res.admins);
          if (res.admins.length > 0) {
            setSelectedAdminId((prev) =>
              res.admins.some((a) => a.id === prev) ? prev : res.admins[0].id
            );
          }
        })
        .catch(() => setError('Could not load coordinator list.'));
    } else {
      setBackupLoading(true);
      api
        .getBackups()
        .then((res) => setBackups(res.backups))
        .catch(() => undefined)
        .finally(() => setBackupLoading(false));
    }
  }, [isOpen, currentAdmin]);

  if (!isOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(selectedAdminId, pin.trim());
      onAuthenticated(res.token, res.admin);
      showToast(`Signed in as ${res.admin.name}`, 'success', 'Admin edit access unlocked.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPin.trim().length < 4) {
      setError('New PIN must be at least 4 characters.');
      return;
    }
    setLoading(true);
    try {
      await api.changePin(currentPin.trim(), newPin.trim());
      showToast('Coordinator PIN updated', 'success');
      setCurrentPin('');
      setNewPin('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update PIN');
    } finally {
      setLoading(false);
    }
  };

  const handleRunBackup = async () => {
    setBackupLoading(true);
    try {
      const res = await api.runBackup();
      setBackups(res.backups);
      showToast('SQLite snapshot created', 'success', res.created ?? 'Backup saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Backup failed', 'error');
    } finally {
      setBackupLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141715]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Authentication"
    >
      <div className="w-full max-w-md rounded-[4px] border border-[#C8C3B6] dark:border-[#343C37] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DFDCD2] dark:border-[#2C342F]">
          <div>
            <h3 className="text-base font-bold text-[#1A231E] dark:text-[#EAE7DF]">
              {currentAdmin ? 'Coordinator Session' : 'Unlock Admin Controls'}
            </h3>
            <p className="text-xs text-[#5B645E] dark:text-stone-400">
              Heritage Institute of Technology, Kolkata
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] px-2 py-1 font-mono text-sm text-[#5B645E] hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        {!currentAdmin ? (
          <form onSubmit={handleLogin} className="p-5 space-y-4">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 mb-1.5">
                Coordinator / Coach
              </label>
              <select
                value={selectedAdminId}
                onChange={(e) => setSelectedAdminId(Number(e.target.value))}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm font-medium text-[#1A231E] dark:text-[#EAE7DF] focus:outline-none focus:border-[#1B4332]"
              >
                {admins.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#5B645E] dark:text-stone-400 mb-1.5">
                Security PIN
              </label>
              <input
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter coordinator PIN"
                autoFocus
                required
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm font-mono text-[#1A231E] dark:text-[#EAE7DF] focus:outline-none focus:border-[#1B4332]"
              />
              <p className="mt-1.5 text-xs text-[#5B645E] dark:text-stone-400">
                Enter the PIN configured in your environment for this HITK Cricket coordinator account.
              </p>
            </div>

            {error && (
              <div className="rounded-[3px] bg-[#FDF2F2] dark:bg-[#2C1818] border border-[#C93B3B] px-3 py-2 text-xs font-medium text-[#991B1B] dark:text-red-300">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] px-3.5 py-1.5 text-sm font-medium text-[#4D5851] dark:text-stone-300 hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="rounded-[3px] bg-[#1B4332] px-4 py-1.5 text-sm font-semibold text-[#FCFBF7] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Verifying...' : 'Unlock Admin Mode'}
              </button>
            </div>
          </form>
        ) : (
          <div className="p-5 space-y-4">
            <div className="rounded-[3px] bg-[#EEF5F0] dark:bg-[#17281F] border border-[#9BBAA6] dark:border-[#2C543E] p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-[#1A231E] dark:text-[#EAE7DF]">
                  {currentAdmin.name}
                </p>
                <p className="text-xs text-[#1B4332] dark:text-emerald-400">
                  {currentAdmin.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="rounded-[3px] border border-[#C93B3B] bg-[#FCFBF7] dark:bg-[#1B201D] px-3 py-1.5 text-xs font-semibold text-[#991B1B] dark:text-red-400 hover:bg-[#FDF2F2] cursor-pointer"
              >
                Lock Session
              </button>
            </div>

            <div className="flex gap-1 rounded-[3px] border border-[#DFDCD2] dark:border-[#2C342F] bg-[#F5F3EE] dark:bg-[#141715] p-1">
              <button
                type="button"
                onClick={() => setActiveTab('security')}
                className={`flex-1 rounded-[2px] py-1.5 text-xs font-semibold cursor-pointer ${
                  activeTab === 'security'
                    ? 'bg-[#FCFBF7] dark:bg-[#222824] text-[#1A231E] dark:text-white border border-[#C8C3B6] dark:border-[#3A433D]'
                    : 'text-[#5B645E] dark:text-stone-400'
                }`}
              >
                Change PIN
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('backups')}
                className={`flex-1 rounded-[2px] py-1.5 text-xs font-semibold cursor-pointer ${
                  activeTab === 'backups'
                    ? 'bg-[#FCFBF7] dark:bg-[#222824] text-[#1A231E] dark:text-white border border-[#C8C3B6] dark:border-[#3A433D]'
                    : 'text-[#5B645E] dark:text-stone-400'
                }`}
              >
                SQLite Snapshots ({backups.length})
              </button>
            </div>

            {activeTab === 'security' ? (
              <form onSubmit={handleChangePin} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#5B645E] dark:text-stone-400 mb-1">
                    Current PIN
                  </label>
                  <input
                    type="password"
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value)}
                    required
                    className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5B645E] dark:text-stone-400 mb-1">
                    New PIN (min 4 characters, 6+ recommended)
                  </label>
                  <input
                    type="password"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    required
                    minLength={4}
                    className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm font-mono"
                  />
                </div>
                {error && (
                  <p className="text-xs font-medium text-[#991B1B] dark:text-red-400">{error}</p>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-[3px] bg-[#1B4332] py-2 text-sm font-semibold text-[#FCFBF7] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                >
                  {loading ? 'Updating...' : 'Update Coordinator PIN'}
                </button>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-[#5B645E] dark:text-stone-400">
                    Automatic snapshots run after attendance writes.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunBackup}
                    disabled={backupLoading}
                    className="rounded-[3px] bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-[#FCFBF7] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                  >
                    {backupLoading ? 'Saving...' : 'Backup Now'}
                  </button>
                </div>
                <div className="max-h-44 overflow-y-auto custom-scrollbar divide-y divide-[#DFDCD2] dark:divide-[#2C342F] rounded-[3px] border border-[#DFDCD2] dark:border-[#2C342F]">
                  {backups.length === 0 ? (
                    <p className="p-3 text-xs text-[#5B645E] text-center">No backups recorded yet.</p>
                  ) : (
                    backups.map((b) => (
                      <div key={b.filename} className="px-3 py-2 flex items-center justify-between text-xs">
                        <span className="truncate font-mono text-[#1A231E] dark:text-stone-300">
                          {b.filename}
                        </span>
                        <span className="text-[#6B746E] shrink-0 ml-2 font-mono">
                          {(b.sizeBytes / 1024).toFixed(0)} KB
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
