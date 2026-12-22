// Tous les patineurs de la LNH pour le simulateur de barème (David, 2026-12-22) : totaux de la
// saison régulière, tous leurs matchs (peu importe le pool), et leur propriétaire dans le pool.
// Staging seulement (onglet masqué en prod). Une lecture de player_game_logs bornée par saison et
// type de match (index), environ 23 000 lignes.
import { createAdminClient } from '@/lib/supabase/admin'

export type LeagueSkater = {
  id: number
  name: string
  position: string
  team: string
  owner: string | null
  gp: number
  goals: number
  assists: number
  blockedShots: number
  hits: number
  shots: number
  faceoffWins: number
  faceoffLosses: number
}

type LogRow = {
  player_id: number; goals: number; assists: number; blocked_shots: number; hits: number
  shots: number; faceoff_wins: number; faceoff_losses: number
}

export async function loadLeagueSkaters(seasonId: number, season: string): Promise<LeagueSkater[]> {
  const db = createAdminClient()
  const start = parseInt(season.split('-')[0], 10)
  const nhlSeason = start * 10000 + start + 1

  const logs: LogRow[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from('player_game_logs')
      .select('player_id, goals, assists, blocked_shots, hits, shots, faceoff_wins, faceoff_losses')
      .eq('season', nhlSeason).eq('game_type', 2)
      .order('id').range(offset, offset + 999)
      .returns<LogRow[]>()
    if (error) throw new Error(error.message)
    logs.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }

  const totals = new Map<number, Omit<LeagueSkater, 'id' | 'name' | 'position' | 'team' | 'owner'>>()
  for (const r of logs) {
    const t = totals.get(r.player_id) ?? { gp: 0, goals: 0, assists: 0, blockedShots: 0, hits: 0, shots: 0, faceoffWins: 0, faceoffLosses: 0 }
    t.gp++
    t.goals += r.goals
    t.assists += r.assists
    t.blockedShots += r.blocked_shots ?? 0
    t.hits += r.hits ?? 0
    t.shots += r.shots ?? 0
    t.faceoffWins += r.faceoff_wins ?? 0
    t.faceoffLosses += r.faceoff_losses ?? 0
    totals.set(r.player_id, t)
  }

  const ids = [...totals.keys()]
  type PlayerRow = { id: number; first_name: string; last_name: string; position: string | null; teams: { code: string } | null }
  const players: PlayerRow[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from('players')
      .select('id, first_name, last_name, position, teams (code)')
      .in('id', ids.slice(i, i + 200))
      .returns<PlayerRow[]>()
    players.push(...(data ?? []))
  }

  const owners = new Map<number, string>()
  const { data: rosters } = await db.from('pooler_rosters')
    .select('player_id, poolers (name)')
    .eq('pool_season_id', seasonId)
    .is('removed_at', null)
    .returns<{ player_id: number; poolers: { name: string } | null }[]>()
  for (const r of rosters ?? []) if (r.poolers) owners.set(r.player_id, r.poolers.name)

  return players
    .filter(p => !(p.position ?? '').toUpperCase().includes('G'))
    .map(p => ({
      id: p.id,
      name: `${p.last_name}, ${p.first_name}`,
      position: p.position ?? '',
      team: p.teams?.code ?? '—',
      owner: owners.get(p.id) ?? null,
      ...totals.get(p.id)!,
    }))
}
