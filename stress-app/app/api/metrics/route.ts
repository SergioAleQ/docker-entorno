import os from 'os';
import { NextResponse } from 'next/server';
import { MECHS, engine } from '@/lib/engine';

export const dynamic = 'force-dynamic';

const g = globalThis as unknown as { __cpuPrev?: { idle: number; total: number } };

function cpuPercent(): number {
  let idle = 0, total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  const prev = g.__cpuPrev;
  g.__cpuPrev = { idle, total };
  if (!prev || total === prev.total) return 0;
  return Math.max(0, Math.min(100, 100 * (1 - (idle - prev.idle) / (total - prev.total))));
}

export async function GET() {
  const e = engine();
  const totalMem = os.totalmem();
  const usedMem = totalMem - os.freemem();

  let db: Record<string, unknown> = {};
  try {
    const p = e.metricsPool;
    const [byState, waiting, locks, size] = await Promise.all([
      p.query(`SELECT coalesce(state,'background') AS state, count(*)::int AS n
               FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1`),
      p.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock'`),
      p.query(`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`),
      p.query(`SELECT pg_size_pretty(coalesce(pg_total_relation_size(to_regclass('stress_log')),0)) AS s`),
    ]);
    const states: Record<string, number> = {};
    byState.rows.forEach((r) => (states[r.state] = r.n));
    db = { states, lockWait: waiting.rows[0].n, locksNotGranted: locks.rows[0].n, logSize: size.rows[0].s };
  } catch (err) {
    db = { error: (err as Error).message };
  }

  const now = Date.now();
  const mechs = Object.fromEntries(
    MECHS.map((m) => {
      const s = e.states[m];
      const elapsed = s.startedAt ? Math.max(1, ((s.running ? now : s.stoppedAt ?? now) - s.startedAt) / 1000) : 1;
      return [m, {
        running: s.running,
        ops: s.ops,
        errors: s.errors,
        opsPerSec: Math.round((s.ops / elapsed) * 10) / 10,
        avgLatMs: s.ops ? Math.round(s.totalLatMs / (s.ops + s.errors)) : 0,
        remainingSec: s.running && s.endsAt ? Math.max(0, Math.round((s.endsAt - now) / 1000)) : 0,
        lastError: s.lastError,
      }];
    })
  );

  return NextResponse.json({
    cpu: Math.round(cpuPercent() * 10) / 10,
    ram: Math.round((usedMem / totalMem) * 1000) / 10,
    ramUsedMb: Math.round(usedMem / 1048576),
    ramTotalMb: Math.round(totalMem / 1048576),
    cores: os.cpus().length,
    load: os.loadavg().map((x) => Math.round(x * 100) / 100),
    db,
    mechs,
  });
}
