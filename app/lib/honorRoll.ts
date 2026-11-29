import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Tableau d'honneur (David, 2026-11-29) — tables pool_honor_roll et pool_honor_baseline
 * (supabase_migrations/pool_honor_roll.sql). Saisons 2011-12 à 2025-26 : podiums importés de
 * Marqueur ; à partir de 2026-27 : les 8 positions, enregistrées par l'admin. Le bilan part de
 * celui de Marqueur (jusqu'à through_season) et y ajoute les saisons plus récentes.
 * Petites tables qui ne changent qu'une fois par an : en cache, vidé par HONOR_ROLL_TAG à l'enregistrement.
 */
export const HONOR_ROLL_TAG = 'honor-roll'

export type HonorPlace = { rank: number; name: string; poolerId: string | null; points: number | null }
export type HonorSeason = { season: string; places: HonorPlace[]; complete: boolean }
export type HonorBilanRow = {
  key: string; name: string; poolerId: string | null
  seasons: number; places: [number, number, number, number, number]
}
export type HonorRoll = { seasons: HonorSeason[]; bilan: HonorBilanRow[] }

async function loadHonorRoll(): Promise<HonorRoll> {
  const db = createAdminClient()
  const [rollRes, baseRes, poolersRes] = await Promise.all([
    db.from('pool_honor_roll').select('season, rank, pooler_name, pooler_id, points, source').order('season', { ascending: false }).order('rank'),
    db.from('pool_honor_baseline').select('*'),
    db.from('poolers').select('id, name'),
  ])
  if (rollRes.error) throw new Error(`pool_honor_roll : ${rollRes.error.message}`)
  if (baseRes.error) throw new Error(`pool_honor_baseline : ${baseRes.error.message}`)
  // Nom actuel du compte quand on le connaît, sinon le nom enregistré (ancien pooler).
  const currentName = new Map((poolersRes.data ?? []).map(p => [p.id as string, p.name as string]))
  const nameOf = (id: string | null, stored: string) => (id && currentName.get(id)) || stored

  const bySeason = new Map<string, HonorSeason>()
  for (const r of rollRes.data ?? []) {
    const season = r.season as string
    if (!bySeason.has(season)) bySeason.set(season, { season, places: [], complete: r.source === 'app' })
    bySeason.get(season)!.places.push({
      rank: r.rank as number,
      name: nameOf(r.pooler_id as string | null, r.pooler_name as string),
      poolerId: (r.pooler_id as string | null) ?? null,
      points: r.points === null ? null : Number(r.points),
    })
  }

  const bilan = new Map<string, HonorBilanRow>()
  const rowFor = (poolerId: string | null, name: string) => {
    const key = poolerId ?? `nom:${name.toLowerCase()}`
    if (!bilan.has(key)) bilan.set(key, { key, name: nameOf(poolerId, name), poolerId, seasons: 0, places: [0, 0, 0, 0, 0] })
    return bilan.get(key)!
  }
  let through = ''
  for (const b of baseRes.data ?? []) {
    const row = rowFor(b.pooler_id as string | null, b.pooler_name as string)
    row.seasons += b.seasons_played as number
    const counts = [b.first_places, b.second_places, b.third_places, b.fourth_places, b.fifth_places] as number[]
    counts.forEach((n, i) => { row.places[i] += n })
    if ((b.through_season as string) > through) through = b.through_season as string
  }
  // Saisons après le bilan de Marqueur : chaque position enregistrée compte (« 2026-27 » > « 2025-26 »).
  for (const s of bySeason.values()) {
    if (s.season <= through) continue
    for (const p of s.places) {
      const row = rowFor(p.poolerId, p.name)
      row.seasons++
      if (p.rank <= 5) row.places[p.rank - 1]++
    }
  }

  const sortedBilan = [...bilan.values()].sort((a, b) => {
    for (let i = 0; i < 5; i++) if (b.places[i] !== a.places[i]) return b.places[i] - a.places[i]
    return a.name.localeCompare(b.name, 'fr')
  })
  return { seasons: [...bySeason.values()], bilan: sortedBilan }
}

export const getHonorRoll = unstable_cache(loadHonorRoll, ['honor-roll-v1'], { revalidate: 86_400, tags: [HONOR_ROLL_TAG] })
