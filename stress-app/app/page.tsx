'use client';

import { useEffect, useRef, useState } from 'react';

type Mech = 'http' | 'query' | 'insert' | 'lock';

interface MechMetrics { running: boolean; ops: number; errors: number; opsPerSec: number; avgLatMs: number; remainingSec: number; lastError: string }
interface Metrics {
  cpu: number; ram: number; ramUsedMb: number; ramTotalMb: number; cores: number; load: number[];
  db: { states?: Record<string, number>; lockWait?: number; locksNotGranted?: number; logSize?: string; error?: string };
  mechs: Record<Mech, MechMetrics>;
}

const INFO: Record<Mech, { title: string; desc: string; fields: string[] }> = {
  http: {
    title: 'HTTP Flood',
    desc: 'Inunda /api/ping con peticiones concurrentes que hacen hashing SHA-256 síncrono: satura el event loop de Node.js.',
    fields: ['connections', 'durationSec', 'work'],
  },
  query: {
    title: 'Query Flood',
    desc: 'Consultas SELECT con 3 JOINs, agregaciones y percentiles sobre 600 mil filas sin índices: CPU de postgres.',
    fields: ['connections', 'durationSec'],
  },
  insert: {
    title: 'Insert Flood',
    desc: 'INSERT masivo en lotes: genera escritura al WAL y a disco (I/O wait).',
    fields: ['connections', 'durationSec', 'batchSize'],
  },
  lock: {
    title: 'Lock Contention',
    desc: 'Transacciones que actualizan la MISMA fila y retienen el lock: aparecen en estado lock wait / pg_locks.',
    fields: ['connections', 'durationSec', 'holdMs'],
  },
};

const LABELS: Record<string, string> = {
  connections: 'Conexiones / workers', durationSec: 'Duración (s)', batchSize: 'Tamaño del lote (filas)',
  holdMs: 'Retención del lock (ms)', work: 'Iteraciones de hash por petición',
};
const DEFAULTS: Record<Mech, Record<string, number>> = {
  http: { connections: 50, durationSec: 120, work: 20000 },
  query: { connections: 8, durationSec: 120 },
  insert: { connections: 10, durationSec: 60, batchSize: 2000 },
  lock: { connections: 20, durationSec: 60, holdMs: 500 },
};

const color = (p: number) => (p < 60 ? 'var(--ok)' : p < 85 ? 'var(--warn)' : 'var(--bad)');

export default function Home() {
  const [m, setM] = useState<Metrics | null>(null);
  const [params, setParams] = useState(DEFAULTS);
  const [latency, setLatency] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const loop = async () => {
      while (alive.current) {
        try {
          const r = await fetch('/api/metrics', { cache: 'no-store' });
          if (r.ok) setM(await r.json());
        } catch { /* el servidor puede estar saturado */ }
        await new Promise((res) => setTimeout(res, 1000));
      }
    };
    const lat = async () => {
      while (alive.current) {
        const t0 = performance.now();
        try { await fetch('/api/ping?work=0', { cache: 'no-store' }); setLatency(Math.round(performance.now() - t0)); }
        catch { setLatency(null); }
        await new Promise((res) => setTimeout(res, 1000));
      }
    };
    void loop(); void lat();
    return () => { alive.current = false; };
  }, []);

  async function call(body: object, label: string) {
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/stress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      setMsg(j.ok ? `✔ ${label}` : `✖ ${j.error}`);
    } catch (e) { setMsg('✖ ' + (e as Error).message); }
    setBusy(false);
  }

  const setP = (mech: Mech, k: string, v: string) =>
    setParams((p) => ({ ...p, [mech]: { ...p[mech], [k]: Number(v) } }));

  return (
    <>
      <header>
        <h1>Stress App · Servidor de aplicaciones bajo estrés</h1>
        <p>Universidad del Valle · Sede Tuluá · Sistemas Operativos — generador de carga controlada para Next.js y PostgreSQL</p>
      </header>

      <div className="grid">
        <div className="card">
          <h2>CPU del sistema</h2>
          <div className="big">{m ? m.cpu.toFixed(1) : '--'}%</div>
          <div className="bar"><div style={{ width: `${m?.cpu ?? 0}%`, background: color(m?.cpu ?? 0) }} /></div>
          <div className="stat">{m?.cores} núcleos · load average <b>{m?.load.join(' / ')}</b></div>
        </div>
        <div className="card">
          <h2>RAM del sistema</h2>
          <div className="big">{m ? m.ram.toFixed(1) : '--'}%</div>
          <div className="bar"><div style={{ width: `${m?.ram ?? 0}%`, background: color(m?.ram ?? 0) }} /></div>
          <div className="stat">{m?.ramUsedMb} MB de {m?.ramTotalMb} MB</div>
        </div>
        <div className="card">
          <h2>Latencia de la web</h2>
          <div className="big" style={{ color: latency === null || latency > 500 ? 'var(--bad)' : latency > 100 ? 'var(--warn)' : 'var(--ok)' }}>
            {latency === null ? 'sin respuesta' : `${latency} ms`}
          </div>
          <div className="stat">Tiempo de respuesta de <b>/api/ping</b> medido desde tu navegador cada segundo.</div>
        </div>
        <div className="card">
          <h2>PostgreSQL (pg_stat_activity)</h2>
          {m?.db.error ? <div className="err">{m.db.error}</div> : (
            <div className="stat">
              {Object.entries(m?.db.states ?? {}).map(([k, v]) => <div key={k}>{k}: <b>{v}</b></div>)}
              <div>lock wait: <b>{m?.db.lockWait ?? 0}</b> · pg_locks no otorgados: <b>{m?.db.locksNotGranted ?? 0}</b></div>
              <div>tamaño de stress_log: <b>{m?.db.logSize}</b></div>
            </div>
          )}
        </div>

        {(Object.keys(INFO) as Mech[]).map((k) => {
          const s = m?.mechs[k];
          return (
            <div className="card" key={k}>
              <h2>{INFO[k].title} <span className={`badge ${s?.running ? 'on' : ''}`}>{s?.running ? `activo · ${s.remainingSec}s` : 'detenido'}</span></h2>
              <p className="desc">{INFO[k].desc}</p>
              {INFO[k].fields.map((f) => (
                <div key={f}>
                  <label>{LABELS[f]}</label>
                  <input type="number" min={1} value={params[k][f]} disabled={s?.running}
                    onChange={(e) => setP(k, f, e.target.value)} />
                </div>
              ))}
              <button className="start" disabled={busy || s?.running} onClick={() => call({ action: 'start', mech: k, params: params[k] }, `${INFO[k].title} iniciado`)}>▶ Iniciar</button>
              <button className="stop" disabled={busy || !s?.running} onClick={() => call({ action: 'stop', mech: k }, `${INFO[k].title} detenido`)}>■ Detener</button>
              <div className="stat">
                operaciones: <b>{s?.ops ?? 0}</b> ({s?.opsPerSec ?? 0}/s) · errores: <b>{s?.errors ?? 0}</b><br />
                latencia media por operación: <b>{s?.avgLatMs ?? 0} ms</b>
              </div>
              {s?.lastError && <div className="err">{s.lastError}</div>}
            </div>
          );
        })}

        <div className="card wide">
          <h2>Control general</h2>
          <button className="stop" onClick={() => call({ action: 'stopAll' }, 'Todo detenido')}>■ Detener todos los mecanismos</button>
          <button className="neutral" onClick={() => call({ action: 'setup' }, 'Tablas y datos de prueba listos')}>Preparar datos de prueba</button>
          <button className="neutral" onClick={() => call({ action: 'cleanup' }, 'stress_log vaciada')}>Vaciar stress_log (liberar disco)</button>
          <div className="stat">{msg}</div>
          <div className="stat">
            Al iniciar Query, Insert o Lock por primera vez se crean las tablas y se cargan ~640 mil filas (tarda unos segundos).
            Después de usar Insert Flood, vacía <b>stress_log</b> para recuperar espacio en disco.
          </div>
        </div>
      </div>
    </>
  );
}
