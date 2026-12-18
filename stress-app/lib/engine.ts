/**
 * Motor de estrés. Vive en el proceso Node de Next.js (singleton en globalThis).
 * Cada mecanismo lanza N "workers" asíncronos que repiten una operación en bucle
 * hasta que se detiene o vence la duración configurada.
 */
import { Pool } from 'pg';
import { randomUUID } from 'crypto';

export type Mech = 'http' | 'query' | 'insert' | 'lock';
export const MECHS: Mech[] = ['http', 'query', 'insert', 'lock'];

export interface Params {
  connections: number; // workers concurrentes (conexiones HTTP o de BD)
  durationSec: number; // duración máxima
  batchSize: number;   // filas por lote (insert)
  holdMs: number;      // tiempo que se retiene un lock (lock contention)
  work: number;        // iteraciones de hash por petición (http flood)
}

export interface MechState {
  running: boolean;
  runId: number;
  startedAt: number | null;
  endsAt: number | null;
  stoppedAt: number | null;
  params: Params | null;
  ops: number;
  errors: number;
  totalLatMs: number;
  lastError: string;
}

interface Engine {
  states: Record<Mech, MechState>;
  pools: Partial<Record<Mech, Pool>>;
  timers: Partial<Record<Mech, NodeJS.Timeout>>;
  metricsPool: Pool;
  setup?: Promise<void>;
}

const emptyState = (): MechState => ({
  running: false, runId: 0, startedAt: null, endsAt: null, stoppedAt: null, params: null,
  ops: 0, errors: 0, totalLatMs: 0, lastError: '',
});

const g = globalThis as unknown as { __stressEngine?: Engine };

export function engine(): Engine {
  if (!g.__stressEngine) {
    g.__stressEngine = {
      states: { http: emptyState(), query: emptyState(), insert: emptyState(), lock: emptyState() },
      pools: {},
      timers: {},
      // Pool pequeño y aparte para métricas: sigue respondiendo aunque los demás estén saturados
      metricsPool: new Pool({ max: 3, connectionTimeoutMillis: 5000 }),
    };
  }
  return g.__stressEngine;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Esquema y datos de prueba ----------
export function ensureSetup(): Promise<void> {
  const e = engine();
  if (!e.setup) {
    e.setup = (async () => {
      const p = e.metricsPool;
      await p.query(`
        CREATE TABLE IF NOT EXISTS stress_customers (id INT PRIMARY KEY, name TEXT, city TEXT);
        CREATE TABLE IF NOT EXISTS stress_items (id INT PRIMARY KEY, category TEXT, price NUMERIC(10,2));
        CREATE TABLE IF NOT EXISTS stress_orders (
          id BIGSERIAL PRIMARY KEY, customer_id INT, item_id INT, qty INT, created_at TIMESTAMP DEFAULT now());
        CREATE TABLE IF NOT EXISTS stress_log (id BIGSERIAL PRIMARY KEY, payload TEXT, created_at TIMESTAMP DEFAULT now());
        CREATE TABLE IF NOT EXISTS stress_lock (id INT PRIMARY KEY, counter BIGINT DEFAULT 0);
        INSERT INTO stress_lock (id, counter) VALUES (1, 0) ON CONFLICT DO NOTHING;
      `);
      const { rows } = await p.query('SELECT count(*)::int AS n FROM stress_orders');
      if (rows[0].n === 0) {
        // Sin índices en customer_id/item_id a propósito: obliga a joins y escaneos costosos
        await p.query(`
          INSERT INTO stress_customers SELECT i, 'cliente_'||i, 'ciudad_'||(i%50) FROM generate_series(1,20000) i
            ON CONFLICT DO NOTHING;
          INSERT INTO stress_items SELECT i, 'cat_'||(i%40), round((random()*500)::numeric,2) FROM generate_series(1,20000) i
            ON CONFLICT DO NOTHING;
          INSERT INTO stress_orders (customer_id, item_id, qty, created_at)
            SELECT 1+(random()*19999)::int, 1+(random()*19999)::int, 1+(random()*9)::int,
                   now() - (random()*365)*interval '1 day'
            FROM generate_series(1,600000);
          ANALYZE;
        `);
      }
    })().catch((err) => { e.setup = undefined; throw err; });
  }
  return e.setup;
}

export async function cleanupLog(): Promise<void> {
  await engine().metricsPool.query('TRUNCATE stress_log; UPDATE stress_lock SET counter=0 WHERE id=1;');
}

// ---------- Operaciones de cada mecanismo ----------
const HEAVY_SQL = `
  SELECT i.category, date_trunc('day', o.created_at) AS dia, count(*) AS pedidos,
         sum(o.qty * i.price) AS total, avg(o.qty) AS prom,
         percentile_cont(0.9) WITHIN GROUP (ORDER BY o.qty * i.price) AS p90
  FROM stress_orders o
  JOIN stress_items i ON i.id = o.item_id
  JOIN stress_customers c ON c.id = o.customer_id
  WHERE c.id % 7 <> 3
  GROUP BY i.category, dia
  ORDER BY total DESC
  LIMIT 50`;

function cpuWork(n: number) {
  let h = Buffer.from('semilla');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createHash } = require('crypto');
  for (let i = 0; i < n; i++) h = createHash('sha256').update(h).digest();
  return h.toString('hex');
}
export { cpuWork };

function makeOp(mech: Mech, p: Params, pool?: Pool): () => Promise<void> {
  switch (mech) {
    case 'http': {
      const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
      return async () => {
        const r = await fetch(`${base}/api/ping?work=${p.work}`, { cache: 'no-store' });
        await r.text();
      };
    }
    case 'query':
      return async () => { await pool!.query(HEAVY_SQL); };
    case 'insert':
      return async () => {
        const rows = Array.from({ length: p.batchSize }, () => randomUUID() + 'x'.repeat(200));
        await pool!.query('INSERT INTO stress_log (payload) SELECT unnest($1::text[])', [rows]);
      };
    case 'lock':
      return async () => {
        const c = await pool!.connect();
        try {
          await c.query('BEGIN');
          await c.query('UPDATE stress_lock SET counter = counter + 1 WHERE id = 1'); // todos pelean por la misma fila
          await c.query('SELECT pg_sleep($1)', [p.holdMs / 1000]);                     // se retiene el lock
          await c.query('COMMIT');
        } catch (err) {
          await c.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          c.release();
        }
      };
  }
}

async function worker(mech: Mech, runId: number, op: () => Promise<void>) {
  const st = engine().states[mech];
  while (st.running && st.runId === runId) {
    const t0 = performance.now();
    try {
      await op();
      st.ops++;
    } catch (err) {
      st.errors++;
      st.lastError = String((err as Error).message).slice(0, 200);
      await sleep(100);
    }
    st.totalLatMs += performance.now() - t0;
  }
}

export async function startMech(mech: Mech, p: Params) {
  const e = engine();
  const st = e.states[mech];
  if (st.running) return;
  if (mech !== 'http') await ensureSetup();

  const connections = Math.max(1, Math.min(p.connections, 200));
  let pool: Pool | undefined;
  if (mech !== 'http') {
    pool = new Pool({ max: connections, connectionTimeoutMillis: 0 });
    e.pools[mech] = pool;
  }
  Object.assign(st, emptyState(), {
    running: true,
    runId: st.runId + 1,
    startedAt: Date.now(),
    endsAt: Date.now() + p.durationSec * 1000,
    params: { ...p, connections },
  });
  const op = makeOp(mech, st.params!, pool);
  for (let i = 0; i < connections; i++) void worker(mech, st.runId, op);
  e.timers[mech] = setTimeout(() => void stopMech(mech), p.durationSec * 1000);
}

export async function stopMech(mech: Mech) {
  const e = engine();
  const st = e.states[mech];
  if (st.running) st.stoppedAt = Date.now();
  st.running = false;
  st.endsAt = null;
  if (e.timers[mech]) clearTimeout(e.timers[mech]);
  const pool = e.pools[mech];
  if (pool) {
    delete e.pools[mech];
    void pool.end().catch(() => {});
  }
}

export async function stopAll() {
  for (const m of MECHS) await stopMech(m);
}
