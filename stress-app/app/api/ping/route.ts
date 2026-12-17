import { NextResponse } from 'next/server';
import { cpuWork } from '@/lib/engine';

export const dynamic = 'force-dynamic';

// Endpoint de prueba que consume CPU de forma SÍNCRONA: bloquea el event loop de Node.
// work=0 responde de inmediato (se usa para medir la latencia desde el dashboard).
export async function GET(req: Request) {
  const work = Math.min(Number(new URL(req.url).searchParams.get('work') ?? 0), 2_000_000);
  const hash = work > 0 ? cpuWork(work) : '';
  return NextResponse.json({ ok: true, work, hash: hash.slice(0, 8), t: Date.now() });
}
