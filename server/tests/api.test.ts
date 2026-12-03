import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { createDatabase } from '../src/db.js';
import { seedDatabaseIfEmpty } from '../src/seed.js';
import { sanitizeExcelCell, syncMasterExcelFile } from '../src/export.js';
import { createApp } from '../src/app.js';

const TEST_PIN = 'test-pin-9421';

async function startTestServer() {
  process.env.HITK_ADMIN_PIN = TEST_PIN;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hitk-api-test-'));
  const db = await createDatabase(path.join(tmpDir, 'test.db'));
  await seedDatabaseIfEmpty(db);
  const app = createApp(db, 'test-secret-key-minimum-32-characters-long');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    db,
    baseUrl,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.client.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('libSQL ACID schema, auth, atomic attendance, safe delete, and Excel export', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Health & Foreign Keys
    const healthRes = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as {
      status: string;
      engine: string;
      foreignKeys: boolean;
      counts: { activePlayers: number; totalLogs: number };
    };
    assert.equal(health.status, 'ok');
    assert.equal(health.engine, 'libsql-local');
    assert.equal(health.foreignKeys, true);
    assert.equal(health.counts.activePlayers, 43);
    assert.equal(health.counts.totalLogs, 0);

    // 2. Unauthenticated mutation rejected
    const unauthRes = await fetch(`${ctx.baseUrl}/api/players`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roll_number: '12600125999',
        name: 'Test Athlete',
        position_role: 'All-Rounder',
      }),
    });
    assert.equal(unauthRes.status, 401);

    // 3. Invalid PIN rejected, valid PIN issues token, brute-force locked at 429
    const badLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminId: 1, pin: '0000' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminId: 1, pin: TEST_PIN }),
    });
    assert.equal(goodLogin.status, 200);
    const { token } = (await goodLogin.json()) as { token: string };
    assert.ok(token.includes('.'));

    for (let i = 0; i < 5; i++) {
      const attempt = await fetch(`${ctx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: 2, pin: 'wrong-pin' }),
      });
      assert.equal(attempt.status, 401);
    }
    const lockedAttempt = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminId: 2, pin: TEST_PIN }),
    });
    assert.equal(lockedAttempt.status, 429);

    assert.equal(sanitizeExcelCell('=CMD("calc")'), '\'=CMD("calc")');
    assert.equal(sanitizeExcelCell('+SUM(A1:A2)'), '\'+SUM(A1:A2)');
    assert.equal(sanitizeExcelCell('-'), '-');

    // 4. Create new player & mark atomic attendance
    const createRes = await fetch(`${ctx.baseUrl}/api/players`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        roll_number: '12600126099',
        name: 'Sayantan Mukherjee',
        position_role: 'Opening Batsman',
        department: 'CSE',
        year: '2nd Year',
        team_wing: 'Senior Squad',
      }),
    });
    assert.equal(createRes.status, 201);
    const { player: createdPlayer } = (await createRes.json()) as {
      player: { id: number; name: string };
    };

    const markRes = await fetch(`${ctx.baseUrl}/api/attendance/mark`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        entries: [
          { playerId: createdPlayer.id, date: '2026-12-01', status: 'Present' },
          { playerId: createdPlayer.id, date: '2026-12-02', status: 'Present' },
          { playerId: createdPlayer.id, date: '2026-12-03', status: 'Excused', notes: 'Exam' },
        ],
        sessionMeta: {
          date: '2026-12-02',
          title: 'Evening Turf Drill',
          session_type: 'Net Practice',
          venue: 'HITK Main Cricket Ground',
        },
      }),
    });
    assert.equal(markRes.status, 200);
    const markBody = (await markRes.json()) as { savedCount: number };
    assert.equal(markBody.savedCount, 3);

    // 5. Heatmap & Streak verification
    const heatRes = await fetch(`${ctx.baseUrl}/api/players/${createdPlayer.id}/heatmap`);
    assert.equal(heatRes.status, 200);
    const heat = (await heatRes.json()) as {
      stats: {
        presentCount: number;
        excusedCount: number;
        currentStreak: number;
        maxStreak: number;
      };
      logs: Array<{ date: string; status: string }>;
    };
    assert.equal(heat.stats.presentCount, 2);
    assert.equal(heat.stats.excusedCount, 1);
    assert.equal(heat.stats.currentStreak, 2);
    assert.equal(heat.stats.maxStreak, 2);
    assert.equal(heat.logs.length, 3);

    // 6. Atomic rollback if an entry references nonexistent player
    const badBatch = await fetch(`${ctx.baseUrl}/api/attendance/mark`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        clearDates: ['2026-12-02'],
        entries: [
          { playerId: createdPlayer.id, date: '2026-12-04', status: 'Present' },
          { playerId: 999999, date: '2026-12-04', status: 'Present' },
        ],
      }),
    });
    assert.equal(badBatch.status, 400);
    const afterRollback = (await (
      await fetch(`${ctx.baseUrl}/api/players/${createdPlayer.id}/heatmap`)
    ).json()) as { logs: Array<{ date: string }> };
    assert.equal(afterRollback.logs.length, 3);

    const clearUnauthenticated = await fetch(`${ctx.baseUrl}/api/attendance/date`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-02' }),
    });
    assert.equal(clearUnauthenticated.status, 401);

    const clearAndMarkRes = await fetch(`${ctx.baseUrl}/api/attendance/mark`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        clearDates: ['2026-12-02'],
        entries: [
          { playerId: createdPlayer.id, date: '2026-12-02', status: 'Absent' },
        ],
      }),
    });
    assert.equal(clearAndMarkRes.status, 200);
    const clearAndMarkBody = (await clearAndMarkRes.json()) as {
      deletedCount: number;
      savedCount: number;
    };
    assert.equal(clearAndMarkBody.deletedCount, 1);
    assert.equal(clearAndMarkBody.savedCount, 1);

    const reMarkedDateRes = await fetch(`${ctx.baseUrl}/api/attendance?date=2026-12-02`);
    const reMarkedDate = (await reMarkedDateRes.json()) as {
      roster: Array<{ id: number; status: string | null }>;
    };
    assert.equal(
      reMarkedDate.roster.find((r) => r.id === createdPlayer.id)?.status,
      'Absent'
    );

    const clearOnlyRes = await fetch(`${ctx.baseUrl}/api/attendance/mark`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ entries: [], clearDates: ['2026-12-02'] }),
    });
    assert.equal(clearOnlyRes.status, 200);
    const clearOnlyBody = (await clearOnlyRes.json()) as {
      deletedCount: number;
      savedCount: number;
    };
    assert.equal(clearOnlyBody.deletedCount, 1);
    assert.equal(clearOnlyBody.savedCount, 0);

    const clearedDateRes = await fetch(`${ctx.baseUrl}/api/attendance?date=2026-12-02`);
    const clearedDate = (await clearedDateRes.json()) as {
      sessionMeta: { title: string } | null;
      roster: Array<{ id: number; status: string | null }>;
    };
    assert.equal(clearedDate.sessionMeta?.title, 'Evening Turf Drill');
    assert.equal(clearedDate.roster.find((r) => r.id === createdPlayer.id)?.status, null);

    const afterClearHeat = (await (
      await fetch(`${ctx.baseUrl}/api/players/${createdPlayer.id}/heatmap`)
    ).json()) as {
      stats: { presentCount: number; excusedCount: number; currentStreak: number; maxStreak: number };
      logs: Array<{ date: string }>;
    };
    assert.equal(afterClearHeat.stats.presentCount, 1);
    assert.equal(afterClearHeat.stats.excusedCount, 1);
    assert.equal(afterClearHeat.stats.currentStreak, 1);
    assert.equal(afterClearHeat.stats.maxStreak, 1);
    assert.equal(afterClearHeat.logs.length, 2);

    // 7. Delete player with history -> soft_deleted, preserves remaining attendance logs
    const delRes = await fetch(`${ctx.baseUrl}/api/players/${createdPlayer.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()) as {
      action: string;
      preservedLogsCount: number;
    };
    assert.equal(delBody.action, 'soft_deleted');
    assert.equal(delBody.preservedLogsCount, 2);

    const dateRes = await fetch(`${ctx.baseUrl}/api/attendance?date=2026-12-01`);
    const dateJson = (await dateRes.json()) as {
      roster: Array<{ id: number; status: string }>;
    };
    const foundHistorical = dateJson.roster.find((r) => r.id === createdPlayer.id);
    assert.ok(foundHistorical);
    assert.equal(foundHistorical.status, 'Present');

    // 8. Excel export returns valid multi-sheet .xlsx workbook & auto-sync writes standalone file
    const excelRes = await fetch(`${ctx.baseUrl}/api/export/excel`);
    assert.equal(excelRes.status, 200);
    const buf = Buffer.from(await excelRes.arrayBuffer());
    const wb = XLSX.read(buf, { type: 'buffer' });
    assert.deepEqual(wb.SheetNames, [
      'Date-Wise Register',
      'Player Summary',
      'Session & Audit Log',
    ]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hitk-cricket-'));
    const tmpDb = await createDatabase(path.join(tmpDir, 'test.db'));
    await seedDatabaseIfEmpty(tmpDb);
    const synced = await syncMasterExcelFile(tmpDb, path.join(tmpDir, 'master.xlsx'));
    assert.ok(synced && fs.existsSync(synced.filePath));
    const diskWb = XLSX.read(fs.readFileSync(synced.filePath), { type: 'buffer' });
    assert.equal(diskWb.SheetNames[0], 'Date-Wise Register');
    tmpDb.client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } finally {
    await ctx.close();
  }
});

test('seeds the roster when admins already exist', async () => {
  process.env.HITK_ADMIN_PIN = TEST_PIN;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hitk-seed-test-'));
  const db = await createDatabase(path.join(tmpDir, 'test.db'));
  try {
    await db.client.execute(
      'INSERT INTO Admins (name, role, pin_hash) VALUES (?, ?, ?)',
      ['Existing admin', 'Coach', 'existing-hash']
    );

    assert.equal(await seedDatabaseIfEmpty(db), true);

    const admins = await db.client.execute('SELECT COUNT(*) AS count FROM Admins');
    const players = await db.client.execute('SELECT COUNT(*) AS count FROM Players');
    assert.equal(Number(admins.rows[0].count), 1);
    assert.equal(Number(players.rows[0].count), 43);
    assert.equal(await seedDatabaseIfEmpty(db), false);
  } finally {
    db.client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
