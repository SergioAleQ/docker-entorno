import { NextResponse } from 'next/server';
import { MECHS, Mech, Params, cleanupLog, engine, ensureSetup, startMech, stopAll, stopMech } from '@/lib/engine';

export const dynamic = 'force-dynamic';

const DEFAULTS: Params = { connections: 20, durationSec: 60, batchSize: 1000, holdMs: 500, work: 20000 };

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { action, mech } = body as { action: string; mech?: Mech; params?: Partial<Params> };
  try {
    if (action === 'stopAll') { await stopAll(); return NextResponse.json({ ok: true }); }
    if (action === 'setup') { await ensureSetup(); return NextResponse.json({ ok: true }); }
    if (action === 'cleanup') { await cleanupLog(); return NextResponse.json({ ok: true }); }
    if (!mech || !MECHS.includes(mech)) return NextResponse.json({ ok: false, error: 'mecanismo inválido' }, { status: 400 });
    if (action === 'stop') { await stopMech(mech); return NextResponse.json({ ok: true }); }
    if (action === 'start') {
      const params: Params = { ...DEFAULTS, ...(body.params ?? {}) };
      await startMech(mech, params);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: false, error: 'acción inválida' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ mechs: engine().states });
}
