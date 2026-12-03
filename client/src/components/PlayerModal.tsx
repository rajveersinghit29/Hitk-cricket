import React, { useEffect, useState } from 'react';
import type { Player } from '../types';

const HITK_DEPARTMENTS = [
  'CSE',
  'CSE (AIML)',
  'CSE (DS)',
  'CSE (IoT)',
  'CSBS',
  'ECE',
  'IT',
  'EE',
  'AEIE',
  'ME',
  'CE',
  'BIO-TECH',
  'CHE',
  'BCA',
  'BBA',
  'MCA',
  'Law',
  'BA LLB (Law)',
  'Law (HLC)',
  'Media Science (THA)',
  'TBD',
];
const HITK_YEARS = ['Senior', 'Trial', '1st Year', '2nd Year', '3rd Year', '4th Year', 'PG'];
const DEFAULT_WINGS = [
  'Senior Squad',
  'Trials Squad',
  'Playing XI',
  'Reserves',
];

interface PlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingPlayer: Player | null;
  availableWings: string[];
  onSubmit: (data: {
    roll_number: string;
    name: string;
    position_role: string;
    department: string;
    year: string;
    team_wing: string;
  }) => Promise<void>;
}

export function PlayerModal({
  isOpen,
  onClose,
  editingPlayer,
  availableWings,
  onSubmit,
}: PlayerModalProps) {
  const [rollNumber, setRollNumber] = useState('');
  const [name, setName] = useState('');
  const [positionRole, setPositionRole] = useState('');
  const [department, setDepartment] = useState('CSE');
  const [year, setYear] = useState('Senior');
  const [teamWing, setTeamWing] = useState('Senior Squad');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingPlayer) {
      setRollNumber(editingPlayer.roll_number);
      setName(editingPlayer.name);
      setPositionRole(editingPlayer.position_role);
      setDepartment(editingPlayer.department);
      setYear(editingPlayer.year);
      setTeamWing(editingPlayer.team_wing);
    } else {
      setRollNumber('');
      setName('');
      setPositionRole('');
      setDepartment('CSE');
      setYear('Trial');
      setTeamWing(availableWings[0] || 'Trials Squad');
    }
  }, [isOpen, editingPlayer, availableWings]);

  if (!isOpen) return null;

  const wingOptions = Array.from(new Set([...DEFAULT_WINGS, ...availableWings]));
  const deptOptions = Array.from(
    new Set(editingPlayer ? [editingPlayer.department, ...HITK_DEPARTMENTS] : HITK_DEPARTMENTS)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onSubmit({
        roll_number: rollNumber.trim(),
        name: name.trim(),
        position_role: positionRole.trim(),
        department,
        year,
        team_wing: teamWing.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save cricketer');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141715]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingPlayer ? 'Edit Cricketer' : 'Add Cricketer'}
    >
      <div className="w-full max-w-lg rounded-[4px] border border-[#C8C3B6] dark:border-[#343C37] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DFDCD2] dark:border-[#2C342F]">
          <div>
            <h3 className="text-base font-bold text-[#1A231E] dark:text-[#EAE7DF]">
              {editingPlayer ? 'Edit Cricketer Profile' : 'Register New Cricketer'}
            </h3>
            <p className="text-xs text-[#5B645E] dark:text-stone-400">
              HITK Cricket Club Squad Roster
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4D5851] dark:text-stone-300 mb-1">
                MAKAUT / College Roll No.
              </label>
              <input
                type="text"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="e.g. 12600124055"
                required
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4D5851] dark:text-stone-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sourav Chatterjee"
                required
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm focus:outline-none focus:border-[#1B4332]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4D5851] dark:text-stone-300 mb-1">
                Cricket Squad
              </label>
              <select
                value={teamWing}
                onChange={(e) => setTeamWing(e.target.value)}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm focus:outline-none focus:border-[#1B4332]"
              >
                {wingOptions.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4D5851] dark:text-stone-300 mb-1">
                Batting / Bowling Role
              </label>
              <input
                type="text"
                value={positionRole}
                onChange={(e) => setPositionRole(e.target.value)}
                placeholder="e.g. Opening Batsman, Fast Bowler"
                required
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm focus:outline-none focus:border-[#1B4332]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4D5851] dark:text-stone-300 mb-1">
                Department
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm focus:outline-none focus:border-[#1B4332]"
              >
                {deptOptions.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4D5851] dark:text-stone-300 mb-1">
                Academic Year
              </label>
              <select
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] bg-[#F5F3EE] dark:bg-[#141715] px-3 py-2 text-sm focus:outline-none focus:border-[#1B4332]"
              >
                {HITK_YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="rounded-[3px] bg-[#FDF2F2] dark:bg-[#2C1818] border border-[#C93B3B] px-3 py-2 text-xs font-medium text-[#991B1B] dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DFDCD2] dark:border-[#2C342F]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[3px] border border-[#C8C3B6] dark:border-[#3A433D] px-4 py-1.5 text-sm font-medium text-[#4D5851] dark:text-stone-300 hover:bg-[#EFECE4] dark:hover:bg-[#252C28] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-[3px] bg-[#1B4332] px-4 py-1.5 text-sm font-semibold text-[#FCFBF7] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : editingPlayer ? 'Save Changes' : 'Add to Squad'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
