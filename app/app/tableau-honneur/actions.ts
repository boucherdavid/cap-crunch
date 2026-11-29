'use server'

import { updateTag } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStandings } from '@/lib/standings'
import { HONOR_ROLL_TAG } from '@/lib/honorRoll'

export type FinalStandingPreview = {
  season: string
  alreadyRecorded: boolean
  rows: { rank: number; poolerId: string; name: string; points: number }[]
}

async function requireAdmin(): Promise<string | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'Non authentifié.'
  const { data: me } = await supabase.from('poolers').select('is_admin').eq('id', user.id).single()
  if (!me?.is_admin) return 'Accès refusé.'
  return null
}

async function buildPreview(): Promise<FinalStandingPreview | { error: string }> {
  const db = createAdminClient()
  const { data: saison } = await db.from('pool_seasons').select('id, season')
    .eq('is_active', true).eq('is_playoff', false).maybeSingle()
  if (!saison) return { error: 'Aucune saison régulière active.' }
  const standings = await getStandings(saison.id)
  if (standings.length === 0) return { error: 'Le classement de la saison est vide.' }
  const { count } = await db.from('pool_honor_roll').select('id', { count: 'exact', head: true }).eq('season', saison.season)
  return {
    season: saison.season as string,
    alreadyRecorded: (count ?? 0) > 0,
    rows: standings.map((s, i) => ({ rank: i + 1, poolerId: s.poolerId, name: s.poolerName, points: s.totalPoints })),
  }
}

export async function previewFinalStandingsAction(): Promise<FinalStandingPreview | { error: string }> {
  const denied = await requireAdmin()
  if (denied) return { error: denied }
  return buildPreview()
}

/** Enregistre le classement actuel de la saison active comme classement final (remplace un
 * enregistrement précédent de la même saison). */
export async function saveFinalStandingsAction(): Promise<{ error?: string }> {
  const denied = await requireAdmin()
  if (denied) return { error: denied }
  const preview = await buildPreview()
  if ('error' in preview) return { error: preview.error }

  const db = createAdminClient()
  const { error: delError } = await db.from('pool_honor_roll').delete().eq('season', preview.season)
  if (delError) return { error: delError.message }
  const { error } = await db.from('pool_honor_roll').insert(preview.rows.map(r => ({
    season: preview.season, rank: r.rank, pooler_name: r.name, pooler_id: r.poolerId,
    points: r.points, source: 'app',
  })))
  if (error) return { error: error.message }
  updateTag(HONOR_ROLL_TAG)
  return {}
}
