'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runRosterBatch, type BatchInput } from '@/lib/rosterBatch'
import { cancelScheduledMovesTouchedBy } from '@/lib/scheduledMoves'

import { undoableDeactivations, startedTeamsOnDate, REACTIVATION_DELAY_FILTER } from '@/lib/gameDayLock'
import { TIME_RE, etDateTimeToIso } from '@/lib/forcedEffectiveTime'
import { getEffectiveCap } from '@/lib/capUtils'
import { isRookieProtected } from '@/lib/rookieProtection'
import { waiverCompletionExpiresAt } from '@/lib/waiverDeadline'
import { fetchInjuriesByPlayerId, type InjuryInfo } from '@/lib/injuries'
import { fetchAhlByPlayerId } from '@/lib/ahlAssignments'
import { fetchScratchesByPlayerId } from '@/lib/lineupStatus'

export type PlayerType = 'actif' | 'reserviste' | 'ltir' | 'recrue'

export type ActionType =
  | 'change_status'
  | 'ltir'
  | 'return_ltir'
  | 'ltir_sign'
  | 'sign'
  | 'release'
  | 'ballotage'

export type RosterStatus = 'actif' | 'reserviste' | 'recrue'

export type RosterEntry = {
  id: number
  playerId: number
  playerType: PlayerType
  firstName: string
  lastName: string
  position: string | null
  teamCode: string | null
  nhlId: number | null
  capNumber: number | null
  isEstimatedCap: boolean
  lastDeactivatedAt: string | null  // ISO timestamp de la dernière désactivation (actif→res ou ltir)
  /** Mise sur LTIR (date effective) — durée minimale, voir submitBatchAction. */
  ltirSince?: string | null
  // Mis en réserve aujourd'hui sans qu'aucun match de son équipe n'ait commencé depuis : peut
  // être réactivé malgré le délai (annulation le jour même, David 2026-10-12, voir gameDayLock.ts).
  undoableToday?: boolean
  recrueEligible: boolean  // encore protégé (isRookieProtected) — peut retourner à la banque de recrues
  injury: InjuryInfo | null  // source CBS Sports/ESPN, voir player_injuries et app/lib/injuries.ts
  /** Club de la Ligue américaine, si le joueur y est (voir lib/ahlAssignments.ts). */
  ahlTeamName?: string | null
  /** Laissé de côté depuis N matchs (voir lib/lineupStatus.ts). */
  benchGames?: number | null
}

export type RosterForPooler = {
  actifs: RosterEntry[]
  reservistes: RosterEntry[]
  ltir: RosterEntry[]
  recrues: RosterEntry[]
}

export type PlayerSearchResult = {
  id: number
  firstName: string
  lastName: string
  position: string | null
  teamCode: string | null
  nhlId: number | null
  capNumber: number | null
  ahlTeamName: string | null
  benchGames: number | null
}

export type SaisonInfo = {
  id: number
  season: string
  poolCap: number
  delaiReactivationJours: number
  dureeMinLtirJours: number
  maxSignaturesAl: number
  maxSignaturesLtir: number
  gestionEffectifsOuvert: boolean
  seasonStarted: boolean
  isPlayoff: boolean
}

export type SigningCounts = {
  al: number
  ltir: number
}

export type BatchActionInput = {
  type: ActionType
  entry1Id?: number
  newType1?: RosterStatus
  entry2Id?: number
  newType2?: RosterStatus
  ltirEntryId?: number
  returnLtirEntryId?: number
  deactivateActifId?: number
  // 'recrue' (David, 2026-11-05 — cas Suzuki/Björck) : renvoyer en banque un actif encore protégé
  // pendant qu'un joueur revient de LTIR ; deactivate() revérifie la protection.
  deactivateNewType?: 'reserviste' | 'ltir' | 'recrue'
  // Retour de LTIR : statut choisi au retour (David, 2026-10-01) — 'actif' par défaut. Le joueur
  // à désactiver en échange (deactivateActifId) est facultatif : le reste de l'ajustement peut
  // se faire par d'autres actions du même lot.
  returnNewType?: 'actif' | 'reserviste'
  newPlayerId?: number
  newPlayerType?: 'actif' | 'reserviste' | 'recrue'
  releaseEntryId?: number
  // Requis pour type='ballotage' — id du waiver_claims 'awarded' que cette action complète,
  // revalidé côté serveur (voir addNewPlayer, actions.ts) pour empêcher d'ajouter n'importe
  // quel joueur sous cette étiquette sans avoir vraiment gagné un ballotage (David, 2026-09-21).
  waiverClaimId?: number
}

// ─── Read actions ─────────────────────────────────────────────────────────────

export async function getActiveSaisonAction(): Promise<SaisonInfo | null> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('pool_seasons')
    .select('id, season, pool_cap, delai_reactivation_jours, duree_min_ltir_jours, max_signatures_al, max_signatures_ltir, gestion_effectifs_ouvert, season_started, is_playoff')
    .eq('is_active', true)
    .eq('is_playoff', false)
    .single()
  if (!data) return null
  return {
    id: data.id,
    season: data.season,
    poolCap: Number(data.pool_cap),
    delaiReactivationJours: data.delai_reactivation_jours ?? 3,
    dureeMinLtirJours: data.duree_min_ltir_jours ?? 0,
    maxSignaturesAl: data.max_signatures_al ?? 10,
    maxSignaturesLtir: data.max_signatures_ltir ?? 2,
    gestionEffectifsOuvert: data.gestion_effectifs_ouvert ?? true,
    seasonStarted: data.season_started ?? true,
    isPlayoff: data.is_playoff ?? false,
  }
}

export async function getPoolerRosterAction(
  poolerId: string,
  saisonId: number,
  season: string,
): Promise<RosterForPooler> {
  const supabase = await createClient()

  const [{ data: rosterData }, { data: deactRows }, { data: settings }, injuriesByPlayerId, ahlByPlayerId, scratchByPlayerId] = await Promise.all([
    supabase
      .from('pooler_rosters')
      .select(`
        id, player_id, player_type, rookie_type, pool_draft_year,
        players (
          first_name, last_name, position, nhl_id,
          teams (code),
          player_contracts (season, cap_number, contract_status, is_elc)
        )
      `)
      .eq('pooler_id', poolerId)
      .eq('pool_season_id', saisonId)
      .eq('is_active', true)
      .order('player_type'),
    supabase
      .from('roster_change_log')
      .select('player_id, changed_at, change_type')
      .eq('pooler_id', poolerId)
      .eq('pool_season_id', saisonId)
      .or(REACTIVATION_DELAY_FILTER)
      .order('changed_at', { ascending: false }),
    supabase.from('app_settings').select('unsigned_player_cap_multiplier').eq('id', 1).maybeSingle(),
    fetchInjuriesByPlayerId(supabase),
    fetchAhlByPlayerId(),
    fetchScratchesByPlayerId(),
  ])
  const unsignedMultiplier = settings?.unsigned_player_cap_multiplier ?? 1.20

  // most recent deactivation date per player
  const deactMap = new Map<number, string>()
  const deactTypeMap = new Map<number, string>()
  for (const row of (deactRows ?? [])) {
    if (!deactMap.has(row.player_id)) {
      deactMap.set(row.player_id, row.changed_at)
      deactTypeMap.set(row.player_id, row.change_type)
    }
  }
  // Mises en réserve et remises en banque annulables aujourd'hui (pas une mise sur LTIR).
  const undoable = await undoableDeactivations(
    (rosterData ?? [])
      .filter((r: any) =>
        (r.player_type === 'reserviste' && deactTypeMap.get(r.player_id) === 'deactivation') ||
        (r.player_type === 'recrue' && deactTypeMap.get(r.player_id) === 'changement_type'))
      .map((r: any) => ({ playerId: r.player_id, teamCode: r.players?.teams?.code ?? null, changedAt: deactMap.get(r.player_id)! })),
  )

  const entries: RosterEntry[] = (rosterData ?? []).map((r: any) => {
    const { cap, isEstimated } = getEffectiveCap(r.players?.player_contracts, season, unsignedMultiplier)
    return {
      id: r.id,
      playerId: r.player_id,
      playerType: (r.player_type === 'agent_libre' ? 'reserviste' : r.player_type) as PlayerType,
      firstName: r.players?.first_name ?? '',
      lastName: r.players?.last_name ?? '',
      position: r.players?.position ?? null,
      teamCode: r.players?.teams?.code ?? null,
      nhlId: r.players?.nhl_id ?? null,
      capNumber: cap || null,
      isEstimatedCap: isEstimated,
      lastDeactivatedAt: deactMap.get(r.player_id) ?? null,
      ltirSince: r.player_type === 'ltir' && deactTypeMap.get(r.player_id) === 'ltir' ? deactMap.get(r.player_id) ?? null : null,
      undoableToday: undoable.has(r.player_id),
      recrueEligible: isRookieProtected(r.rookie_type, r.pool_draft_year, r.players?.player_contracts, season),
      injury: injuriesByPlayerId.get(r.player_id) ?? null,
      ahlTeamName: ahlByPlayerId.get(r.player_id)?.teamName ?? null,
      benchGames: scratchByPlayerId.get(r.player_id)?.games ?? null,
    }
  })

  return {
    actifs:      entries.filter(e => e.playerType === 'actif'),
    reservistes: entries.filter(e => e.playerType === 'reserviste'),
    ltir:        entries.filter(e => e.playerType === 'ltir'),
    recrues:     entries.filter(e => e.playerType === 'recrue'),
  }
}

export async function searchPlayersAction(
  query: string,
  season: string,
  saisonId: number,
): Promise<PlayerSearchResult[]> {
  if (query.length < 2) return []
  const supabase = await createClient()
  const db = createAdminClient()
  // Exclut les joueurs présentement au ballotage (réclamation ouverte ou gagnée en attente de
  // complétion) — jamais signables via la recherche normale, seulement via le bouton
  // "Ballotage" pré-rempli du gagnant (David, 2026-09-21). Filtre côté recherche pour l'UX ;
  // addNewPlayer revalide de toute façon au moment de la soumission.
  // Les deux requêtes partent ensemble (David, 2026-10-02) ; les joueurs au ballotage sont
  // retirés ensuite, d'où quelques résultats de plus demandés que les 20 affichés.
  const [{ data: lockedClaims }, { data }, ahlByPlayerId, scratchByPlayerId] = await Promise.all([
    db.from('waiver_claims').select('player_id').eq('pool_season_id', saisonId).in('status', ['open', 'awarded']),
    supabase
      .from('players')
      .select('id, first_name, last_name, position, nhl_id, teams (code), player_contracts (season, cap_number, contract_status)')
      .or(`last_name.ilike.%${query}%,first_name.ilike.%${query}%`)
      .eq('is_available', true)
      .order('last_name')
      .order('id')
      .limit(40),
    fetchAhlByPlayerId(),
    fetchScratchesByPlayerId(),
  ])
  const lockedIds = new Set((lockedClaims ?? []).map(c => c.player_id))
  return (data ?? []).filter(p => !lockedIds.has(p.id)).slice(0, 20).map((p: any) => ({
    id: p.id,
    firstName: p.first_name,
    lastName: p.last_name,
    position: p.position ?? null,
    teamCode: p.teams?.code ?? null,
    nhlId: p.nhl_id ?? null,
    capNumber: p.player_contracts?.find((c: any) => c.season === season)?.cap_number ?? null,
    ahlTeamName: ahlByPlayerId.get(p.id)?.teamName ?? null,
    benchGames: scratchByPlayerId.get(p.id)?.games ?? null,
  }))
}

export async function getSigningCountsAction(
  poolerId: string,
  saisonId: number,
): Promise<SigningCounts> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('roster_change_log')
    .select('change_type')
    .eq('pooler_id', poolerId)
    .eq('pool_season_id', saisonId)
    .in('change_type', ['signature_agent_libre', 'signature_ltir'])
  const rows = data ?? []
  return {
    al:   rows.filter(r => r.change_type === 'signature_agent_libre').length,
    ltir: rows.filter(r => r.change_type === 'signature_ltir').length,
  }
}

// Date effective forcée par l'admin (David, 2026-10-13) : équipes du panier dont le match de
// cette date est déjà commencé — le changement sera rétroactif pour ce match.
// Avec une heure forcée : seulement les matchs prévus avant cette heure.
export async function getStartedTeamsOnDateAction(date: string, teamCodes: string[], time?: string): Promise<string[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return []
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const atIso = time && TIME_RE.test(time) ? etDateTimeToIso(date, time) : undefined
  return startedTeamsOnDate(date, teamCodes.filter(c => /^[A-Z]{2,4}$/.test(c)).slice(0, 40), atIso)
}

export type AwardedClaim = {
  id: number
  playerId: number
  playerName: string
  position: string | null
  teamCode: string | null
  capNumber: number | null
  awardedAt: string
  /** Minuit qui suit le dernier jour pour compléter (23 h 59 ET affiché — 2026-12-27). */
  completionExpiresAt: string
}

// Claims de ballotage gagnés par ce pooler, en attente qu'il complète lui-même sa transaction
// (David, 2026-09-21) — alimente le bandeau "Ballotage" de GestionEffectifsManager.tsx, seule
// source normale d'un waiverClaimId valide pour addNewPlayer (voir plus bas).
export async function getAwardedWaiverClaimsAction(saisonId: number, poolerId: string, season: string): Promise<AwardedClaim[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: poolerSelf } = await supabase.from('poolers').select('is_admin').eq('id', user.id).single()
  const isAdmin = poolerSelf?.is_admin ?? false
  if (!isAdmin && user.id !== poolerId) return []

  const db = createAdminClient()
  const { data } = await db
    .from('waiver_claims')
    .select('id, player_id, awarded_at, players (first_name, last_name, position, teams (code), player_contracts (season, cap_number, contract_status))')
    .eq('pool_season_id', saisonId)
    .eq('status', 'awarded')
    .eq('awarded_to_pooler_id', poolerId)
    .order('awarded_at')

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((data ?? []) as any[]).map(c => ({
    id: c.id,
    playerId: c.player_id,
    playerName: `${c.players?.last_name ?? ''}, ${c.players?.first_name ?? ''}`,
    position: c.players?.position ?? null,
    teamCode: c.players?.teams?.code ?? null,
    capNumber: c.players?.player_contracts?.find((ct: { season: string }) => ct.season === season)?.cap_number ?? null,
    awardedAt: c.awarded_at,
    completionExpiresAt: waiverCompletionExpiresAt(c.awarded_at).toISOString(),
  }))
}

// ─── Submit action ────────────────────────────────────────────────────────────

export async function submitBatchAction(input: BatchInput): Promise<{ error?: string; warning?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié' }

  const { data: poolerSelf } = await supabase
    .from('poolers').select('is_admin').eq('id', user.id).single()
  const isAdmin = poolerSelf?.is_admin ?? false

  if (!isAdmin && user.id !== input.poolerId) return { error: 'Non autorisé' }
  // Date ou heure d'effet forcée : admin seulement (un pooler ne peut pas antidater un mouvement).
  const safeInput = isAdmin ? input : { ...input, forcedDate: undefined, forcedTime: undefined, forcedAt: undefined }
  const result = await runRosterBatch({ id: user.id, isAdmin }, safeInput)
  // Conflit avec un changement programmé (David, 2026-12-11) : un mouvement immédiat qui touche
  // un joueur d'un lot programmé annule ce lot.
  if (!result.error && !input.dryRun) {
    const cancelled = await cancelScheduledMovesTouchedBy(input.poolerId, input.saisonId, input.actions, user.id)
    if (cancelled > 0) {
      const note = cancelled > 1
        ? `${cancelled} changements programmés touchaient un de ces joueurs : ils ont été annulés.`
        : 'Un changement programmé touchait un de ces joueurs : il a été annulé.'
      return { ...result, warning: [result.warning, note].filter(Boolean).join(' ') }
    }
  }
  return result
}
