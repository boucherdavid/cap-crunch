import { NextResponse } from 'next/server'
import { getAppEnv } from '@/lib/appEnv'
import { applyDueScheduledMoves } from '@/lib/scheduledMoves'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Changements programmés du jour (David, 2026-12-11), déclenché par Vercel Cron peu après minuit
 * (heure de l'Est) — voir `crons` dans vercel.json. Le rattrapage au chargement de l'app
 * (lib/scheduledMoves.ts) sert de filet si la tâche est en retard ; seule la prod la lance.
 * Même protection que /api/cron/stats (CRON_SECRET).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 })
  }
  if (getAppEnv() !== 'production') return NextResponse.json({ skipped: 'Seule la prod lance cette tâche.' })
  const applied = await applyDueScheduledMoves()
  return NextResponse.json({ ok: true, applied })
}
