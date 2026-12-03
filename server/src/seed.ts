import crypto from 'node:crypto';
import { hashPin } from './auth.js';
import {
  execWrite,
  queryOne,
  runTransaction,
  type DatabaseContext,
} from './db.js';

export function resolveInitialAdminPin(): { pin: string; generated: boolean } {
  const configured = process.env.HITK_ADMIN_PIN?.trim();
  if (configured && configured.length >= 4) {
    return { pin: configured, generated: false };
  }
  return {
    pin: String(crypto.randomInt(100000, 999999)),
    generated: true,
  };
}

interface SeedPlayer {
  roll_number: string;
  name: string;
  position_role: string;
  department: string;
  year: string;
  team_wing: string;
}

const SEED_ADMINS = [
  { name: 'HITK Cricket Coach', role: 'Head Coach' },
  { name: 'Senior Squad Coordinator', role: 'Core Squad Admin' },
  { name: 'Trials Coordinator', role: 'Trials & Selection Admin' },
];

const SEED_PLAYERS: SeedPlayer[] = [
  { roll_number: 'SENIOR-01', name: 'Anurag', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-02', name: 'Raunak', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-03', name: 'Shivanshu', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-04', name: 'Vedant', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-05', name: 'Rakesh', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-06', name: 'Atul', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-07', name: 'Sahil', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-08', name: 'Ritrish', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-09', name: 'Saurya', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-10', name: 'Rajveer', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-11', name: 'Sagnik', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-12', name: 'Kunal', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-13', name: 'Shivank', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },
  { roll_number: 'SENIOR-14', name: 'Soumbha', position_role: 'All-Rounder', department: 'TBD', year: 'Senior', team_wing: 'Senior Squad' },

  { roll_number: '2641077', name: 'Trinanjann Mondal', position_role: 'Bowler', department: 'BBA', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '26202', name: 'Sagnik Manna', position_role: 'Bowler', department: 'BA LLB (Law)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2660042', name: 'Raj Kumar Sinha', position_role: 'Bowler', department: 'CSBS', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2652202', name: 'Rabindra Nath Biswas', position_role: 'Bowler', department: 'ECE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2656051', name: 'Suhail Chakraborty', position_role: 'Bowler', department: 'BIO-TECH', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2642094', name: 'Rohit Patra', position_role: 'Bowler', department: 'BCA', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2559073', name: 'Asmit Maiti', position_role: 'Bowler', department: 'EE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '26052', name: 'Anik Bhowmick', position_role: 'Bowler', department: 'Law (HLC)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2559061', name: 'Ranajit Das', position_role: 'Bowler', department: 'EE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: 'TRIAL-10', name: 'Ratul Mondal', position_role: 'Bowler', department: 'ECE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2661055', name: 'Adib Aman', position_role: 'Batsman', department: 'CSE (AIML)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2653010', name: 'Raj Mandal', position_role: 'Bowler', department: 'AEIE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2660070', name: 'Niranjan Kumar Yadav', position_role: 'Wicket-Keeper', department: 'CSBS', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2654049', name: 'Nikhil Sharma', position_role: 'Bowler', department: 'IT', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2661063', name: 'Raghav Talwar', position_role: 'Batsman', department: 'CSE (AIML)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2653006', name: 'Aditya Mishra', position_role: 'Bowler', department: 'AEIE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '26159', name: 'Aditya Kumar Jha', position_role: 'Bowler', department: 'Law', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2651045', name: 'Sangam Mehta', position_role: 'Bowler', department: 'CSE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2651041', name: 'Amber Priyadarshi', position_role: 'Bowler', department: 'CSE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2663009', name: 'Aryan Prince', position_role: 'Bowler', department: 'CSE (IoT)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2662051', name: 'Yash Haritwal', position_role: 'Bowler', department: 'CSE (DS)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2659068', name: 'Pranjal Dey', position_role: 'Batsman', department: 'EE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '114333', name: 'Subhronil Ghosh', position_role: 'Bowler', department: 'Media Science (THA)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2662154', name: 'Suyash Gupta', position_role: 'All-Rounder', department: 'CSE (DS)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2651044', name: 'Rajaram Banerjee', position_role: 'Batsman', department: 'CSE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2663045', name: 'Deep Pratim Gope', position_role: 'Bowling All-Rounder', department: 'CSE (IoT)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2652160', name: 'Saurya Rai', position_role: 'Batting All-Rounder', department: 'ECE', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2661147', name: 'Royal Kumar', position_role: 'Bowler', department: 'CSE (AIML)', year: 'Trial', team_wing: 'Trials Squad' },
  { roll_number: '2651082', name: 'Prince Kumar Sony', position_role: 'Bowler', department: 'CSE', year: 'Trial', team_wing: 'Trials Squad' },
];

/**
 * Seeds the verified 43-player HITK Cricket Master Roster and coordinators
 * when the database is empty.
 */
export async function seedDatabaseIfEmpty(db: DatabaseContext): Promise<boolean> {
  const adminCountRow = await queryOne<{ count: number }>(
    db.client,
    'SELECT COUNT(*) AS count FROM Admins'
  );
  const playerCountRow = await queryOne<{ count: number }>(
    db.client,
    'SELECT COUNT(*) AS count FROM Players'
  );

  const seedAdmins = (adminCountRow?.count ?? 0) === 0;
  const seedPlayers = (playerCountRow?.count ?? 0) === 0;
  if (!seedAdmins && !seedPlayers) {
    return false;
  }

  await runTransaction(db, async (tx) => {
    if (seedAdmins) {
      const { pin, generated } = resolveInitialAdminPin();
      const pinHash = hashPin(pin);
      if (generated) {
        console.warn(
          `[HITK Cricket Tracker] HITK_ADMIN_PIN was not set in env; generated one-time setup PIN: ${pin}`
        );
      }

      for (const admin of SEED_ADMINS) {
        await execWrite(
          tx,
          'INSERT INTO Admins (name, role, pin_hash) VALUES (?, ?, ?)',
          [admin.name, admin.role, pinHash]
        );
      }
    }

    if (seedPlayers) {
      for (const player of SEED_PLAYERS) {
        await execWrite(
          tx,
          `INSERT INTO Players (roll_number, name, position_role, department, year, team_wing)
         VALUES (?, ?, ?, ?, ?, ?)`,
          [
            player.roll_number,
            player.name,
            player.position_role,
            player.department,
            player.year,
            player.team_wing,
          ]
        );
      }
    }
  });

  return true;
}
