import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getDataVersion } from '@/lib/dataVersion'

const etDayFormat = new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'America/Toronto',
  year: 'numeric', month: '2-digit', day: '2-digit',
})

function etDay(ms: number): string {
  return etDayFormat.format(new Date(ms))
}

/**
 * Barème simulé (David, 2026-12-22 — docs/nouveau_bareme_pointage.md) : points de plus par
 * statistique, s'ajoutant au pointage du pool, avec une pondération pour les défenseurs et une pour
 * les attaquants (gardiens inchangés). Seulement pour la page de comparaison de staging
 * (/admin/donnees?tab=bareme) : le classement officiel ne passe jamais ce paramètre, et les colonnes
 * lues ici (blocked_shots, faceoff_wins, faceoff_losses, hits, shots) n'existent qu'en staging.
 */
export type SimWeights = {
  goal: number        // bonus par but, en plus du point
  blockedShot: number
  hit: number         // mise en échec
  shot: number        // tir au but
  faceoffNet: number  // mise au jeu nette (gagnées − perdues)
  faceoffWin: number  // mise au jeu gagnée (variante simple)
}
export type ScoringSimulation = { D: SimWeights; F: SimWeights }

export type SimStats = { goals: number; blockedShots: number; hits: number; shots: number; faceoffWins: number; faceoffLosses: number }

/** Points de plus d'un bloc de stats, par statistique (pour la ventilation de la page). */
export function simulatedBreakdown(position: string, st: SimStats, sim: ScoringSimulation): Record<keyof SimWeights, number> {
  const p = (position ?? '').toUpperCase()
  const zero = { goal: 0, blockedShot: 0, hit: 0, shot: 0, faceoffNet: 0, faceoffWin: 0 }
  if (p.includes('G')) return zero
  const w = p.includes('D') ? sim.D : sim.F
  return {
    goal: st.goals * w.goal,
    blockedShot: st.blockedShots * w.blockedShot,
    hit: st.hits * w.hit,
    shot: st.shots * w.shot,
    faceoffNet: (st.faceoffWins - st.faceoffLosses) * w.faceoffNet,
    faceoffWin: st.faceoffWins * w.faceoffWin,
  }
}

function simulatedExtra(position: string, st: SimStats, sim: ScoringSimulation): number {
  return Object.values(simulatedBreakdown(position, st, sim)).reduce((a, b) => a + b, 0)
}

export type PeriodContrib = {
  goals: number
  assists: number
  goalie_wins: number
  goalie_otl: number
  goalie_shutouts: number
  gamesPlayed: number
  points: number
  addedAt: string        // ISO — début de la période
  removedAt: string | null  // null = période ouverte (joueur toujours actif)
}

export type PlayerContrib = {
  nhlId: number | null
  firstName: string
  lastName: string
  position: string
  playerType: string
  stillRostered: boolean  // false = a quitté le pooler (échangé/libéré) — playerType reflète son dernier statut, pas son état actuel
  teamAbbrev: string
  gamesPlayed: number
  goals: number
  assists: number
  goalieWins: number
  goalieOtl: number
  goalieShutouts: number
  poolPoints: number
  addedAt: string | null
  periods: PeriodContrib[]  // une entrée par fenêtre d'activation (>1 si trade + re-acquisition)
  // Barème simulé seulement : totaux des périodes actives et points qu'ils ajoutent.
  simStats?: SimStats
  extraPoints?: number
}

export type PoolerStanding = {
  poolerId: string
  poolerName: string
  totalPoints: number
  players: PlayerContrib[]
}

type StatBlock = {
  goals: number
  assists: number
  goalie_wins: number
  goalie_otl: number
  goalie_shutouts: number
}

type ScoringPts = {
  goal: number
  assist: number
  goalie_win: number
  goalie_otl: number
  goalie_shutout: number
}

function calcPoints(s: StatBlock, pts: ScoringPts): number {
  return (
    s.goals           * pts.goal +
    s.assists         * pts.assist +
    s.goalie_wins     * pts.goalie_win +
    s.goalie_otl      * pts.goalie_otl +
    s.goalie_shutouts * pts.goalie_shutout
  )
}

/** "2025-26" → 20252026 */
function toNhlSeasonInt(season: string): number {
  const startYear = parseInt(season.split('-')[0])
  return startYear * 10000 + (startYear + 1)
}

function scoringFrom(rows: { stat_key: string; points: number }[] | null): ScoringPts {
  const scoring: Record<string, number> = {}
  for (const r of rows ?? []) scoring[r.stat_key] = Number(r.points)
  return {
    goal:           scoring.goal           ?? 1,
    assist:         scoring.assist         ?? 1,
    goalie_win:     scoring.goalie_win     ?? 2,
    goalie_otl:     scoring.goalie_otl     ?? 1,
    goalie_shutout: scoring.goalie_shutout ?? 2,
  }
}

/**
 * Points de saison régulière de ces joueurs, tous leurs matchs confondus, selon le pointage du
 * pool — comme s'ils avaient été actifs toute la saison (Simulation, David, 2026-12-07). Lecture
 * bornée par l'index (player_id, season, game_type).
 */
export async function seasonPointsByPlayer(
  seasonId: string | number, playerIds: number[],
): Promise<Map<number, { points: number; games: number }>> {
  const result = new Map<number, { points: number; games: number }>()
  if (playerIds.length === 0) return result
  const admin = createAdminClient()
  const [scoringRes, seasonRes] = await Promise.all([
    admin.from('scoring_config').select('stat_key, points').in('scope', ['regular', 'both']),
    admin.from('pool_seasons').select('season').eq('id', seasonId).single(),
  ])
  const pts = scoringFrom(must<{ stat_key: string; points: number }[]>(scoringRes, 'scoring_config'))
  const season = must<{ season: string }>(seasonRes, 'pool_seasons')?.season
  if (!season) return result
  const logs = await fetchAllPages<GameLogRow & { id: number }>(() => admin
    .from('player_game_logs')
    .select('id, player_id, game_start_time, goals, assists, goalie_wins, goalie_otl, goalie_shutouts')
    .in('player_id', playerIds)
    .eq('season', toNhlSeasonInt(season))
    .eq('game_type', 2), 'player_game_logs')
  for (const id of playerIds) result.set(id, { points: 0, games: 0 })
  for (const gl of logs) {
    const r = result.get(gl.player_id)
    if (!r) continue
    r.points += calcPoints(gl, pts)
    r.games++
  }
  return result
}

type GameLogRow = {
  player_id: number
  game_start_time: string
  goals: number
  assists: number
  goalie_wins: number
  goalie_otl: number
  goalie_shutouts: number
  blocked_shots?: number
  faceoff_wins?: number
  faceoff_losses?: number
  hits?: number
  shots?: number
}

const GAME_LOG_COLUMNS = 'player_id, game_start_time, goals, assists, goalie_wins, goalie_otl, goalie_shutouts'
const GAME_LOG_COLUMNS_SIM = `${GAME_LOG_COLUMNS}, blocked_shots, faceoff_wins, faceoff_losses, hits, shots`

export type DateRange = { from: string; to: string }  // ISO — from inclusif, to exclusif

export type RosterEvent = { changedAt: number; newType: string; oldType: string | null }

/**
 * Statut d'un joueur chez un pooler à un instant donné, d'après ses événements
 * `roster_change_log` triés par date effective (voir les explications dans buildStandings).
 * Partagé avec le pointage de la soirée (lib/liveNight.ts) pour attribuer chaque match selon
 * l'alignement en vigueur au moment du match.
 */
export function statusAtFromEvents(events: RosterEvent[] | undefined, timeMs: number, fallback: string): string {
  if (!events || events.length === 0) return fallback
  if (timeMs < events[0].changedAt) return events[0].oldType ?? fallback
  let result = fallback
  for (const e of events) {
    if (e.changedAt > timeMs) break
    result = e.newType
  }
  return result
}

// La version fait partie de la clé (arguments de la fonction) : une écriture dans une table
// source change la version, donc la clé, et le calcul est refait une seule fois pour tout le monde.
const cachedStandings = unstable_cache(
  async (seasonId: string, range: DateRange | null, _version: number) =>
    buildStandings(createAdminClient(), seasonId, range ?? undefined),
  ['standings-v2'],
  { revalidate: 86_400 },
)

/**
 * Classement mis en cache (David, 2026-10-14) — à utiliser partout plutôt que buildStandings(),
 * qui relit tous les matchs de la saison. Mêmes résultats : le cache est invalidé par la version
 * de `data_versions` (voir lib/dataVersion.ts), incrémentée à chaque mouvement ou import.
 */
export async function getStandings(seasonId: string | number, range?: DateRange): Promise<PoolerStanding[]> {
  const version = await getDataVersion('standings')
  if (version === null) return buildStandings(createAdminClient(), seasonId, range)
  try {
    return await cachedStandings(String(seasonId), range ?? null, version)
  } catch (err) {
    // Lecture en échec : buildStandings() lève, donc rien n'a été mis en cache. On réessaie une
    // fois sans cache plutôt que d'afficher un classement vide (2026-11-25).
    console.error('[standings] calcul en cache en échec, nouvel essai sans cache', err)
    return buildStandings(createAdminClient(), seasonId, range)
  }
}

/** Lève sur une erreur Supabase : un résultat vide dû à une lecture ratée ne doit jamais être
 * mis en cache (2026-11-25 — classement quotidien vide toute une matinée après l'import). */
function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T | null {
  if (res.error) throw new Error(`buildStandings — lecture de ${what} en échec : ${res.error.message}`)
  return res.data
}

/** Toutes les pages d'une requête triée par id (limite de 1000 lignes de Supabase). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAllPages<T>(build: () => any, what: string): Promise<T[]> {
  const PAGE = 1000
  const rows: T[] = []
  for (let offset = 0; ; offset += PAGE) {
    const page = must<T[]>(await build().order('id').range(offset, offset + PAGE - 1), what) ?? []
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function buildStandings(supabase: any, seasonId: string | number, range?: DateRange, simulation?: ScoringSimulation): Promise<PoolerStanding[]> {
  const [rosterRows, scoringRes, seasonRes] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchAllPages<any>(() => supabase
      .from('pooler_rosters')
      .select('player_type, added_at, removed_at, poolers(id, name), players(id, first_name, last_name, position, nhl_id, teams(code))')
      .eq('pool_season_id', seasonId), 'pooler_rosters'),
    supabase.from('scoring_config').select('stat_key, points').in('scope', ['regular', 'both']),
    supabase.from('pool_seasons').select('season').eq('id', seasonId).single(),
  ])
  const scoringRows = must<{ stat_key: string; points: number }[]>(scoringRes, 'scoring_config')
  const seasonRow = must<{ season: string }>(seasonRes, 'pool_seasons')

  const pts = scoringFrom(scoringRows)

  const nhlSeason = seasonRow?.season ? toNhlSeasonInt(seasonRow.season) : null
  if (!nhlSeason) return []

  // IDs uniques des joueurs dans le pool
  const playerIds = [...new Set(
    (rosterRows ?? []).map((r: any) => r.players?.id).filter(Boolean) as number[]
  )]
  if (playerIds.length === 0) return []

  // Game logs saison régulière — pagination pour dépasser la limite Supabase
  const admin = createAdminClient()
  const PAGE = 1000
  const gameLogRows: GameLogRow[] = []
  let offset = 0
  while (true) {
    let query = admin
      .from('player_game_logs')
      .select(simulation ? GAME_LOG_COLUMNS_SIM : GAME_LOG_COLUMNS)
      .in('player_id', playerIds)
      .eq('season', nhlSeason)
      .eq('game_type', 2)
    if (range) query = query.gte('game_start_time', range.from).lt('game_start_time', range.to)
    // Colonnes choisies dynamiquement (barème simulé) : le type déduit de la chaîne est perdu.
    const res = await query.order('id').range(offset, offset + PAGE - 1).returns<GameLogRow[]>()
    const page = must<GameLogRow[]>(res as { data: GameLogRow[] | null; error: { message: string } | null }, 'player_game_logs')
    if (!page || page.length === 0) break
    gameLogRows.push(...(page as GameLogRow[]))
    if (page.length < PAGE) break
    offset += PAGE
  }

  // Index par player_id
  const logsByPlayer = new Map<number, GameLogRow[]>()
  for (const gl of (gameLogRows ?? []) as GameLogRow[]) {
    if (!logsByPlayer.has(gl.player_id)) logsByPlayer.set(gl.player_id, [])
    logsByPlayer.get(gl.player_id)!.push(gl)
  }

  // Historique des changements de type (actif/réserviste/ltir/recrue) par (pooler, joueur),
  // pour ne compter les points d'une période que pendant les segments où le joueur était
  // réellement actif — un simple changement de player_type (deactivate/activate/type_change)
  // ne crée pas de nouvelle ligne pooler_rosters, donc une période peut couvrir plusieurs
  // statuts successifs.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const changeLogRows = await fetchAllPages<any>(() => admin
    .from('roster_change_log')
    .select('pooler_id, player_id, changed_at, new_type, old_type')
    .eq('pool_season_id', seasonId)
    .not('new_type', 'is', null), 'roster_change_log')

  const eventsByKey = new Map<string, { changedAt: number; newType: string; oldType: string | null }[]>()
  for (const r of (changeLogRows ?? []) as { pooler_id: string; player_id: number; changed_at: string; new_type: string; old_type: string | null }[]) {
    const key = `${r.pooler_id}::${r.player_id}`
    if (!eventsByKey.has(key)) eventsByKey.set(key, [])
    eventsByKey.get(key)!.push({ changedAt: new Date(r.changed_at).getTime(), newType: r.new_type, oldType: r.old_type })
  }
  for (const events of eventsByKey.values()) events.sort((a, b) => a.changedAt - b.changedAt)

  // Statut du joueur à un instant donné : dernier événement connu avant ce moment,
  // ou `fallback` (player_type de la ligne) si aucun événement ne précède (ex: rosters
  // initiaux en mode init, qui ne journalisent rien).
  // Cas particulier : si le tout premier événement connu (trié par date effective, pas par
  // date de saisie) survient APRÈS l'instant demandé, `fallback` (le player_type courant,
  // donc le plus récent) serait faux — on utilise plutôt le old_type de cet événement, qui
  // représente le statut juste avant que la date effective saisie ne l'écrase. Arrive quand
  // une correction Historique (ex: Changement de type) porte une date antérieure au premier
  // événement réellement journalisé pour ce joueur (ex: son ajout initial en temps réel).
  function statusAt(key: string, timeMs: number, fallback: string): string {
    return statusAtFromEvents(eventsByKey.get(key), timeMs, fallback)
  }

  // Découpe une ligne pooler_rosters (added_at→removed_at) en fenêtres "actif" contiguës,
  // pour qu'un joueur réactivé plusieurs fois dans la saison (recrue/réserviste↔actif, sans
  // jamais quitter le pool) affiche une période distincte par fenêtre plutôt qu'une seule
  // période couvrant toute la ligne.
  function activeSegments(
    key: string,
    addedAtMs: number,
    removedAtMs: number | null,
    fallback: string,
  ): { start: number; end: number | null }[] {
    const events = eventsByKey.get(key) ?? []
    const boundarySet = new Set<number>([addedAtMs])
    for (const e of events) {
      if (e.changedAt > addedAtMs && (removedAtMs === null || e.changedAt < removedAtMs)) {
        boundarySet.add(e.changedAt)
      }
    }
    if (removedAtMs !== null) boundarySet.add(removedAtMs)
    const boundaries = Array.from(boundarySet).sort((a, b) => a - b)

    const segments: { start: number; end: number | null }[] = []
    for (let i = 0; i < boundaries.length; i++) {
      const segStart = boundaries[i]
      const segEnd = i + 1 < boundaries.length ? boundaries[i + 1] : removedAtMs
      if (segEnd !== null && segEnd <= segStart) continue
      if (statusAt(key, segStart, fallback) !== 'actif') continue
      const prev = segments[segments.length - 1]
      if (prev && prev.end === segStart) {
        prev.end = segEnd
      } else {
        segments.push({ start: segStart, end: segEnd })
      }
    }
    return segments
  }

  // Affichage seulement (David, 2026-10-19) — aucun point ne change, puisqu'aucun match n'a lieu
  // dans ce qui est fusionné ou retiré. Une désactivation annulée le jour même sans match entre
  // les deux (ex : Marchenko, réserve 14 h 00 → actif 14 h 44) donne une seule période, et une
  // fenêtre active de moins d'une journée sans aucun match (l'autre joueur de cet aller-retour)
  // n'est pas affichée.
  function tidySameDaySegments(
    segments: { start: number; end: number | null }[],
    logs: { game_start_time: string }[],
  ): { start: number; end: number | null }[] {
    const gameTimes = logs.map(gl => new Date(gl.game_start_time).getTime())
    const hasGame = (from: number, to: number | null) =>
      gameTimes.some(t => t > from && (to === null || t <= to))
    const sameEtDay = (a: number, b: number) => etDay(a) === etDay(b)

    const merged: { start: number; end: number | null }[] = []
    for (const seg of segments) {
      const prev = merged[merged.length - 1]
      if (prev && prev.end !== null && sameEtDay(prev.end, seg.start) && !hasGame(prev.end, seg.start)) {
        prev.end = seg.end
      } else {
        merged.push({ ...seg })
      }
    }
    return merged.filter(s => !(s.end !== null && sameEtDay(s.start, s.end) && !hasGame(s.start, s.end)))
  }

  const poolerMap = new Map<string, { name: string; players: PlayerContrib[] }>()

  // Grouper les roster rows par (pooler.id, player.id)
  // Un joueur échangé puis re-acquis a plusieurs rows → plusieurs périodes
  type GroupEntry = {
    pooler: { id: string; name: string }
    player: { id: number; first_name: string; last_name: string; position: string; nhl_id: number | null; teams: { code: string } | null }
    rows: { player_type: string; added_at: string | null; removed_at: string | null }[]
  }
  const groups = new Map<string, GroupEntry>()

  for (const row of (rosterRows ?? []) as any[]) {
    const pooler = row.poolers as { id: string; name: string } | null
    const player = row.players as GroupEntry['player'] | null
    if (!pooler || !player) continue

    if (!poolerMap.has(pooler.id)) poolerMap.set(pooler.id, { name: pooler.name, players: [] })

    const key = `${pooler.id}::${player.id}`
    if (!groups.has(key)) groups.set(key, { pooler, player, rows: [] })
    groups.get(key)!.rows.push({ player_type: row.player_type, added_at: row.added_at, removed_at: row.removed_at })
  }

  for (const { pooler, player, rows } of groups.values()) {
    // Trier par date d'ajout croissante
    rows.sort((a, b) => (a.added_at ?? '').localeCompare(b.added_at ?? ''))

    const logs = logsByPlayer.get(player.id) ?? []
    const periods: PeriodContrib[] = []
    const key = `${pooler.id}::${player.id}`
    const simTotal: SimStats = { goals: 0, blockedShots: 0, hits: 0, shots: 0, faceoffWins: 0, faceoffLosses: 0 }

    for (const row of rows) {
      const addedAt  = row.added_at  ? new Date(row.added_at)  : null
      const removedAt = row.removed_at ? new Date(row.removed_at) : null
      if (!addedAt) continue

      const segments = tidySameDaySegments(
        activeSegments(key, addedAt.getTime(), removedAt ? removedAt.getTime() : null, row.player_type),
        logs,
      )

      for (const seg of segments) {
        const earned: StatBlock = { goals: 0, assists: 0, goalie_wins: 0, goalie_otl: 0, goalie_shutouts: 0 }
        let gamesPlayed = 0
        const segSim: SimStats = { goals: 0, blockedShots: 0, hits: 0, shots: 0, faceoffWins: 0, faceoffLosses: 0 }

        for (const gl of logs) {
          const gameTime = new Date(gl.game_start_time).getTime()
          if (gameTime <= seg.start) continue
          if (seg.end !== null && gameTime > seg.end) continue
          segSim.goals         += gl.goals
          segSim.blockedShots  += gl.blocked_shots ?? 0
          segSim.hits          += gl.hits ?? 0
          segSim.shots         += gl.shots ?? 0
          segSim.faceoffWins   += gl.faceoff_wins ?? 0
          segSim.faceoffLosses += gl.faceoff_losses ?? 0
          earned.goals           += gl.goals
          earned.assists         += gl.assists
          earned.goalie_wins     += gl.goalie_wins
          earned.goalie_otl      += gl.goalie_otl
          earned.goalie_shutouts += gl.goalie_shutouts
          gamesPlayed++
        }

        for (const k of Object.keys(simTotal) as (keyof SimStats)[]) simTotal[k] += segSim[k]
        periods.push({
          goals:           earned.goals,
          assists:         earned.assists,
          goalie_wins:     earned.goalie_wins,
          goalie_otl:      earned.goalie_otl,
          goalie_shutouts: earned.goalie_shutouts,
          gamesPlayed,
          points:          calcPoints(earned, pts) + (simulation ? simulatedExtra(player.position, segSim, simulation) : 0),
          addedAt:         new Date(seg.start).toISOString(),
          removedAt:       seg.end !== null ? new Date(seg.end).toISOString() : null,
        })
      }
    }

    // Totaux : somme de toutes les périodes
    const total: StatBlock = periods.reduce(
      (acc, p) => ({
        goals:           acc.goals           + p.goals,
        assists:         acc.assists         + p.assists,
        goalie_wins:     acc.goalie_wins     + p.goalie_wins,
        goalie_otl:      acc.goalie_otl      + p.goalie_otl,
        goalie_shutouts: acc.goalie_shutouts + p.goalie_shutouts,
      }),
      { goals: 0, assists: 0, goalie_wins: 0, goalie_otl: 0, goalie_shutouts: 0 },
    )

    // player_type = la période la plus récente (dernière row)
    const currentRow = rows[rows.length - 1]
    const stillRostered = currentRow.removed_at === null

    // Un joueur actuellement `recrue` sans aucune période active n'a jamais quitté la
    // banque de recrues (rien à afficher) — mais s'il a été actif à un moment (periods
    // non vide), sa contribution passée doit rester visible même si son statut final est
    // redevenu recrue (ex: rétrogradé après un échange).
    if (currentRow.player_type === 'recrue' && periods.length === 0) continue

    // Un joueur libéré (David, 2026-09-08 — libéré en pré-saison via le libre-service,
    // /repechage-agents-libres) alors que sa dernière ligne n'a jamais eu de added_at réel
    // (Mode init met added_at à null ; il ne devient réel qu'au clic sur "Démarrer la
    // saison") n'a jamais vraiment fait partie de l'alignement — l'afficher comme "PARTI"
    // avec 0 partout n'apporte rien et encombre l'alignement affiché. Distinct d'un joueur
    // relâché après un vrai début de saison (added_at non nul) : celui-là garde sa trace
    // même si periods est vide pour une autre raison (ex: jamais activé, resté réserviste).
    if (!stillRostered && currentRow.added_at === null) continue

    poolerMap.get(pooler.id)!.players.push({
      nhlId:          player.nhl_id,
      firstName:      player.first_name,
      lastName:       player.last_name,
      position:       player.position,
      playerType:     currentRow.player_type,
      stillRostered,
      teamAbbrev:     player.teams?.code ?? '—',
      gamesPlayed:    periods.reduce((s, p) => s + p.gamesPlayed, 0),
      goals:          total.goals,
      assists:        total.assists,
      goalieWins:     total.goalie_wins,
      goalieOtl:      total.goalie_otl,
      goalieShutouts: total.goalie_shutouts,
      poolPoints:     periods.reduce((s, p) => s + p.points, 0),
      addedAt:        rows[0].added_at ?? null,  // première activation
      periods,
      ...(simulation ? {
        simStats: simTotal,
        extraPoints: simulatedExtra(player.position, simTotal, simulation),
      } : {}),
    })
  }

  return Array.from(poolerMap.entries())
    .map(([poolerId, { name, players }]) => ({
      poolerId,
      poolerName: name,
      // poolPoints est désormais calculé match par match selon le statut réel du joueur
      // à ce moment (statusAt) — plus besoin de filtrer par statut actuel ici, sinon un
      // joueur benché aujourd'hui perdrait les points gagnés pendant qu'il était actif.
      totalPoints: players.reduce((s, p) => s + p.poolPoints, 0),
      players,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.poolerName.localeCompare(b.poolerName))
}
