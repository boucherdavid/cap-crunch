import { createClient } from '@/lib/supabase/server'
import BlessuresTable from './BlessuresTable'
import { computeDatesDisagree, computeLtirEligible, countInjurySources, isOnNhlIr, playedSinceInjury, MIN_INJURY_SOURCES } from '@/lib/ltirEligibility'
import { fetchGamesMissedByPlayerId, fetchLastGameByPlayerId, fetchLtirSettings } from '@/lib/injuries'

export const metadata = { title: 'Blessures LNH' }
export const dynamic = 'force-dynamic'

export type InjuryRow = {
  playerId: number
  nhlId: number | null
  firstName: string
  lastName: string
  position: string | null
  teamCode: string | null
  inCbs: boolean
  confirmed: boolean  // au moins 2 sources sur 3 (voir MIN_INJURY_SOURCES)
  injuryType: string
  status: string
  updatedLabel: string
  eligible: boolean
  backInAction: boolean  // encore listé, mais a rejoué récemment (règle 0)
  estReturnDate: string | null
  cbsReturnDate: string | null
  espnEstReturnDate: string | null
  espnStatusDesc: string | null
  espnNote: string | null
  mp: { status: string | null; returnDate: string | null; gamesMissed: number | null; gamesToMiss: number | null; description: string | null } | null
  firstSeenAt: string | null
  datesDisagree: boolean
  owner: { poolerId: string; poolerName: string; playerType: 'actif' | 'reserviste' | 'recrue' | 'ltir' } | null
}

/** Qui possède chaque joueur dans la saison active, peu importe son type de roster —
 * contexte utile ici (contrairement au widget d'accueil, cette page couvre toute la LNH,
 * pas seulement les actifs/réservistes du pool). */
async function fetchOwnerByPlayerId(): Promise<Map<number, { poolerId: string; poolerName: string; playerType: 'actif' | 'reserviste' | 'recrue' | 'ltir' }>> {
  try {
    const supabase = await createClient()
    const { data: season } = await supabase
      .from('pool_seasons')
      .select('id')
      .eq('is_active', true)
      .eq('is_playoff', false)
      .single()
    if (!season) return new Map()

    const { data: rosters } = await supabase
      .from('pooler_rosters')
      .select('player_id, pooler_id, player_type, poolers (name)')
      .eq('pool_season_id', season.id)
      .eq('is_active', true)
    if (!rosters) return new Map()

    const map = new Map<number, { poolerId: string; poolerName: string; playerType: 'actif' | 'reserviste' | 'recrue' | 'ltir' }>()
    for (const r of rosters as unknown as { player_id: number; pooler_id: string; player_type: string; poolers: { name: string } | null }[]) {
      const type = r.player_type === 'agent_libre' ? 'reserviste' : r.player_type
      if (r.poolers && ['actif', 'reserviste', 'recrue', 'ltir'].includes(type)) {
        map.set(r.player_id, { poolerId: r.pooler_id, poolerName: r.poolers.name, playerType: type as 'actif' | 'reserviste' | 'recrue' | 'ltir' })
      }
    }
    return map
  } catch {
    return new Map()
  }
}

export default async function BlessuresPage() {
  const supabase = await createClient()

  const [{ data: injuriesData }, ownerByPlayerId, ltirSettings, { data: { user } }] = await Promise.all([
    supabase
      .from('player_injuries')
      .select('player_id, in_cbs, cbs_return_date, injury_type, status, updated_label, est_return_date, espn_est_return_date, espn_status_desc, espn_note, mp_status, mp_return_date, mp_games_missed, mp_games_to_miss, mp_description, first_seen_at, players (id, nhl_id, first_name, last_name, position, teams (code))')
      .order('player_id'),
    fetchOwnerByPlayerId(),
    fetchLtirSettings(supabase),
    supabase.auth.getUser(),
  ])

  const lastGames = await fetchLastGameByPlayerId((injuriesData ?? []).map(r => r.player_id as number), ltirSettings)
  const gamesMissed = await fetchGamesMissedByPlayerId(lastGames)

  const rows: InjuryRow[] = (injuriesData ?? [])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((row: any) => {
      const player = row.players
      if (!player) return null
      const confirmed = countInjurySources(row) >= MIN_INJURY_SOURCES
      const eligibility = {
        estReturnDate: row.est_return_date,
        firstSeenAt: row.first_seen_at,
        onNhlIr: isOnNhlIr(row.status, row.espn_status_desc, row.mp_status),
        lastGameAt: lastGames.get(row.player_id) ?? null,
        gamesMissedSinceLastGame: gamesMissed.get(row.player_id) ?? null,
      }
      return {
        playerId: player.id,
        nhlId: player.nhl_id,
        firstName: player.first_name,
        lastName: player.last_name,
        position: player.position,
        teamCode: player.teams?.code ?? null,
        inCbs: row.in_cbs !== false,
        confirmed,
        injuryType: row.injury_type ?? '',
        status: row.status ?? '',
        updatedLabel: row.updated_label ?? '',
        eligible: confirmed && computeLtirEligible(eligibility, ltirSettings),
        backInAction: playedSinceInjury(eligibility, ltirSettings),
        estReturnDate: row.est_return_date,
        cbsReturnDate: row.cbs_return_date,
        espnEstReturnDate: row.espn_est_return_date,
        espnStatusDesc: row.espn_status_desc,
        espnNote: row.espn_note,
        mp: row.mp_status || row.mp_return_date
          ? { status: row.mp_status, returnDate: row.mp_return_date, gamesMissed: row.mp_games_missed, gamesToMiss: row.mp_games_to_miss, description: row.mp_description }
          : null,
        firstSeenAt: row.first_seen_at,
        datesDisagree: computeDatesDisagree(row.est_return_date, row.espn_est_return_date, ltirSettings),
        owner: ownerByPlayerId.get(player.id) ?? null,
      }
    })
    .filter((r: InjuryRow | null): r is InjuryRow => r !== null)

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <BlessuresTable rows={rows} myPoolerId={user?.id ?? null} />
    </div>
  )
}
