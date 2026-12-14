'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { getEffectiveCap, getSignedCap, nextSeasonOf, projectedPoolCap, type UnsignedStatus } from '@/lib/capUtils'
import { isRookieProtected } from '@/lib/rookieProtection'
import { getStandings, seasonPointsByPlayer, statusAtFromEvents, type RosterEvent } from '@/lib/standings'

function posBucket(position: string | null): 'forward' | 'defense' | 'goalie' {
  const pos = (position ?? '').toUpperCase()
  if (pos.includes('G')) return 'goalie'
  if (pos.includes('D')) return 'defense'
  return 'forward'
}

// Contrat de la saison suivante, chargé en même temps que celui de la saison actuelle : changer
// de saison dans la simulation ne relit rien (David, 2026-12-12). Sans contrat signé : 0 $.
export type NextSeasonInfo = { cap: number; status: UnsignedStatus; bankEligible: boolean }

export type SimulationPlayerResult = {
  id: number
  first_name: string
  last_name: string
  position: string | null
  cap_number: number
  is_elc: boolean
  next: NextSeasonInfo
  team_code: string | null
  // null = agent libre ; sinon le nom du pooler qui le possède actuellement.
  owner_name: string | null
}

// Recherche pour /simulation — variante de searchSandboxFreeAgentsAction
// (repechage-agents-libres/actions.ts) gardée séparée exprès pour ne rien changer au bac à
// sable pré-saison. Différence voulue par David (2026-09-14) : les joueurs déjà possédés par
// un AUTRE pooler restent dans les résultats (pratique pour simuler une transaction), au lieu
// d'être exclus comme dans le bac à sable — seulement annotés `owner_name` pour que ce soit
// clair qu'ils ne sont pas réellement disponibles. Seuls les joueurs déjà dans l'alignement du
// pooler courant sont exclus (déjà visibles dans la colonne de gauche).
export async function searchSimulationPlayersAction(
  saisonId: number,
  opts: {
    query?: string; position?: 'forward' | 'defense' | 'goalie'; maxSalary?: number; elcOnly?: boolean; teamCode?: string
    // Admin qui simule pour un autre pooler (David, 2026-10-13) : exclut les joueurs de ce
    // pooler plutôt que les siens. Ignoré (retour à soi-même) si l'appelant n'est pas admin.
    forPoolerId?: string
    // Salaires de la saison suivante : joueurs sous contrat cette saison ou la suivante (sans
    // contrat pour la suivante : salaire fictif au choix du pooler, David, 2026-12-14).
    nextSeason?: boolean
  },
): Promise<{ players: SimulationPlayerResult[]; truncated: boolean }> {
  const supabase = await createClient()
  // Requêtes indépendantes lancées ensemble plutôt qu'une après l'autre (David, 2026-10-02 —
  // même accélération que la recherche de « Mes listes »).
  const [{ data: { user } }, { data: saison }, { data: onRoster }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('pool_seasons').select('season').eq('id', saisonId).single(),
    supabase.from('pooler_rosters').select('player_id, pooler_id, poolers(name)').eq('pool_season_id', saisonId).eq('is_active', true),
  ])
  if (!user) return { players: [], truncated: false }
  if (!saison) return { players: [], truncated: false }

  let subjectId = user.id
  if (opts.forPoolerId && opts.forPoolerId !== user.id) {
    const { data: me } = await supabase.from('poolers').select('is_admin').eq('id', user.id).single()
    if (me?.is_admin) subjectId = opts.forPoolerId
  }

  const q = (opts.query ?? '').trim()
  const ownerByPlayer = new Map<number, string>()
  const ownIds = new Set<number>()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const r of (onRoster ?? []) as any[]) {
    if (r.pooler_id === subjectId) { ownIds.add(r.player_id); continue }
    ownerByPlayer.set(r.player_id, r.poolers?.name ?? '?')
  }

  const next = nextSeasonOf(saison.season)
  // Sert seulement à filtrer : les contrats des deux saisons sont lus ensuite, au complet.
  const contractsSelect = 'player_contracts!inner (season)'
  const teamsSelect = opts.teamCode ? 'teams!inner (code)' : 'teams (code)'
  const selectStr = `id, first_name, last_name, position, ${teamsSelect}, ${contractsSelect}`

  let dbQuery = supabase.from('players').select(selectStr)
  if (q.length >= 2) {
    const safeQ = q.replace(/[,()]/g, '')
    dbQuery = dbQuery.or(`first_name.ilike.%${safeQ}%,last_name.ilike.%${safeQ}%`)
  }
  dbQuery = dbQuery.in('player_contracts.season', opts.nextSeason ? [saison.season, next] : [saison.season])
  dbQuery = dbQuery.not('player_contracts.cap_number', 'is', null)
  if (opts.maxSalary != null) dbQuery = dbQuery.lte('player_contracts.cap_number', opts.maxSalary)
  if (opts.elcOnly) dbQuery = dbQuery.eq('player_contracts.is_elc', true)
  if (opts.teamCode) dbQuery = dbQuery.eq('teams.code', opts.teamCode)
  if (ownIds.size > 0) dbQuery = dbQuery.not('id', 'in', `(${Array.from(ownIds).join(',')})`)
  const limit = q.length >= 2 ? 15 : (opts.teamCode ? 40 : 150)
  dbQuery = dbQuery.order('teams(code)', { ascending: true }).order('last_name').limit(limit)

  const { data } = await dbQuery
  const truncated = (data ?? []).length >= limit
  // Contrats des deux saisons, pour les joueurs trouvés seulement : la jointure filtrée ci-dessus
  // cache les lignes hors filtre (salaire maximum, ELC).
  const foundIds = ((data ?? []) as unknown as { id: number }[]).map(p => p.id)
  const contractsByPlayer = new Map<number, SimContract[]>()
  if (foundIds.length > 0) {
    const { data: rows } = await supabase
      .from('player_contracts')
      .select('player_id, season, cap_number, contract_status, is_elc')
      .in('player_id', foundIds)
      .in('season', [saison.season, next])
    for (const c of (rows ?? []) as (SimContract & { player_id: number })[]) {
      contractsByPlayer.set(c.player_id, [...(contractsByPlayer.get(c.player_id) ?? []), c])
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const players: SimulationPlayerResult[] = ((data ?? []) as any[]).map(p => {
    const contracts = contractsByPlayer.get(p.id) ?? []
    const contract = contracts.find(c => c.season === saison.season)
    return {
      id: p.id,
      first_name: p.first_name,
      last_name: p.last_name,
      position: p.position ?? null,
      team_code: p.teams?.code ?? null,
      cap_number: contract?.cap_number ?? 0,
      is_elc: contract?.is_elc ?? false,
      next: nextInfoFreeAgent(contracts, next),
      owner_name: ownerByPlayer.get(p.id) ?? null,
    }
  })

  // Salaire affiché : celui de la saison choisie, sinon le salaire actuel (pas encore re-signé).
  const shownCap = (p: SimulationPlayerResult) => (opts.nextSeason && p.next.cap > 0 ? p.next.cap : p.cap_number)
  const shownElc = (p: SimulationPlayerResult) => (opts.nextSeason && p.next.cap > 0 ? p.next.bankEligible : p.is_elc)
  const filtered = players.filter(p =>
    (!opts.position || posBucket(p.position) === opts.position)
    // En saison suivante, la requête a pu retenir un joueur pour le contrat de l'autre saison.
    && (opts.maxSalary == null || shownCap(p) <= opts.maxSalary)
    && (!opts.elcOnly || shownElc(p)))

  // Agents libres d'abord, puis même tri que le bac à sable (équipe → salaire décroissant →
  // alphabétique).
  filtered.sort((a, b) =>
    (a.owner_name ? 1 : 0) - (b.owner_name ? 1 : 0)
    || (a.team_code ?? '').localeCompare(b.team_code ?? '')
    || shownCap(b) - shownCap(a)
    || a.last_name.localeCompare(b.last_name),
  )

  return { players: filtered, truncated }
}

type SimContract = { season: string; cap_number: number | null; contract_status: string | null; is_elc: boolean | null }

// Joueur ajouté (agent libre) : admissible à la banque s'il est sous ELC cette saison-là.
function nextInfoFreeAgent(contracts: SimContract[], next: string): NextSeasonInfo {
  return { ...getSignedCap(contracts, next), bankEligible: !!contracts.find(c => c.season === next)?.is_elc }
}

// Charge un seul joueur par id — utilisé pour pré-remplir la simulation depuis un lien externe
// (ex: "Analyser" sur un joueur au ballotage, BallotageTab.tsx). Toujours traité comme un agent
// libre (owner_name null) : un joueur au ballotage n'est possédé par personne pendant sa
// fenêtre de réclamation (David, 2026-09-21).
export async function loadPlayerByIdAction(saisonId: number, playerId: number): Promise<{ player: SimulationPlayerResult | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { player: null }

  const { data: saison } = await supabase.from('pool_seasons').select('season').eq('id', saisonId).single()
  if (!saison) return { player: null }

  const { data: p } = await supabase
    .from('players')
    .select('id, first_name, last_name, position, teams (code), player_contracts (season, cap_number, contract_status, is_elc)')
    .eq('id', playerId)
    .maybeSingle()
  if (!p) return { player: null }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const contracts = ((p as any).player_contracts ?? []) as SimContract[]
  const contract = contracts.find(c => c.season === saison.season)
  return {
    player: {
      id: p.id,
      first_name: p.first_name,
      last_name: p.last_name,
      position: p.position ?? null,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      team_code: (p as any).teams?.code ?? null,
      cap_number: contract?.cap_number ?? 0,
      is_elc: contract?.is_elc ?? false,
      next: nextInfoFreeAgent(contracts, nextSeasonOf(saison.season)),
      owner_name: null,
    },
  }
}

export type SimRosterEntry = {
  roster_id: number
  player_id: number
  player_type: string
  playerName: string
  firstName: string
  lastName: string
  position: string | null
  cap_number: number
  isEstimatedCap: boolean
  // Encore protégé (règle du pool) : peut être remis en banque de recrues dans la simulation.
  bankEligible: boolean
  next: NextSeasonInfo
}

// Version allégée de loadPresaisonDataAction (admin/presaison/actions.ts) — seulement
// l'alignement et le cap d'UN pooler (pas de mécanique de file d'attente/tour de repêchage,
// qui ne s'applique pas ici). Utilisable à l'année (voir /simulation, David, 2026-09-14).
// Paramétrée par poolerId plutôt que figée sur l'utilisateur courant (David, 2026-09-14 suite
// — onglet Transaction) : un alignement de pooler est déjà consultable publiquement sur
// /poolers/[id], donc aucun souci à le charger en lecture pour un autre pooler que soi-même.
// Inclut désormais 'ltir' (exclu du cap, voir capUtils) — auparavant seulement actif/reserviste,
// ce qui empêchait de simuler une mise sur IR.
export async function loadRosterForSimulationAction(saisonId: number, poolerId: string): Promise<{
  error?: string
  roster?: SimRosterEntry[]
  poolCap?: number
  // Plafond projeté de la saison suivante ; null s'il n'est pas encore connu.
  nextPoolCap?: number | null
  season?: string
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié.' }

  const { data: saison } = await supabase.from('pool_seasons').select('pool_cap, season, next_nhl_cap, cap_multiplier').eq('id', saisonId).single()
  if (!saison) return { error: 'Saison introuvable.' }

  const { data: settings } = await supabase.from('app_settings').select('unsigned_player_cap_multiplier').eq('id', 1).maybeSingle()
  const unsignedMultiplier = settings?.unsigned_player_cap_multiplier ?? 1.20

  const { data: rows } = await supabase
    .from('pooler_rosters')
    .select('id, player_id, player_type, rookie_type, pool_draft_year, players (first_name, last_name, position, player_contracts (season, cap_number, contract_status, is_elc))')
    .eq('pooler_id', poolerId)
    .eq('pool_season_id', saisonId)
    .eq('is_active', true)
    .in('player_type', ['actif', 'reserviste', 'ltir'])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const roster = ((rows ?? []) as any[]).map(r => toSimRosterEntry(r, r.player_type, saison.season, unsignedMultiplier))

  return {
    roster, poolCap: saison.pool_cap, season: saison.season,
    nextPoolCap: projectedPoolCap(saison.next_nhl_cap, saison.cap_multiplier),
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toSimRosterEntry(r: any, playerType: string, season: string, unsignedMultiplier: number): SimRosterEntry {
  const contracts = r.players?.player_contracts ?? []
  const { cap, isEstimated } = getEffectiveCap(contracts, season, unsignedMultiplier)
  return {
    roster_id: r.id,
    player_id: r.player_id,
    player_type: playerType,
    playerName: `${r.players?.last_name}, ${r.players?.first_name}`,
    firstName: r.players?.first_name ?? '',
    lastName: r.players?.last_name ?? '',
    position: r.players?.position ?? null,
    cap_number: cap,
    isEstimatedCap: isEstimated,
    bankEligible: isRookieProtected(r.rookie_type ?? null, r.pool_draft_year ?? null, contracts, season),
    next: nextInfoOwned(r, season),
  }
}

// Joueur d'un alignement ou d'une banque : protection recrue évaluée pour la saison suivante.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function nextInfoOwned(r: any, season: string): NextSeasonInfo {
  const contracts = r.players?.player_contracts ?? []
  const next = nextSeasonOf(season)
  return {
    ...getSignedCap(contracts, next),
    bankEligible: isRookieProtected(r.rookie_type ?? null, r.pool_draft_year ?? null, contracts, next),
  }
}

/**
 * Alignement d'un pooler tel qu'il était le matin d'une date (8 h, heure de l'Est — même
 * convention qu'une date forcée) : lignes pooler_rosters en vigueur à ce moment, statut d'après
 * roster_change_log, comme le classement (David, 2026-12-07). Salaires de la saison actuelle.
 * Recrues en banque exclues, comme dans loadRosterForSimulationAction.
 */
export async function loadRosterAtDateAction(saisonId: number, poolerId: string, date: string): Promise<{
  error?: string
  roster?: SimRosterEntry[]
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Date invalide.' }
  const at = Date.parse(`${date}T12:00:00Z`)

  const [{ data: saison }, { data: settings }, { data: rows }, { data: events }] = await Promise.all([
    supabase.from('pool_seasons').select('season').eq('id', saisonId).single(),
    supabase.from('app_settings').select('unsigned_player_cap_multiplier').eq('id', 1).maybeSingle(),
    supabase
      .from('pooler_rosters')
      .select('id, player_id, player_type, rookie_type, pool_draft_year, added_at, removed_at, players (first_name, last_name, position, player_contracts (season, cap_number, contract_status, is_elc))')
      .eq('pooler_id', poolerId)
      .eq('pool_season_id', saisonId)
      .not('added_at', 'is', null)
      .lte('added_at', new Date(at).toISOString()),
    supabase
      .from('roster_change_log')
      .select('player_id, changed_at, new_type, old_type')
      .eq('pooler_id', poolerId)
      .eq('pool_season_id', saisonId)
      .not('new_type', 'is', null),
  ])
  if (!saison) return { error: 'Saison introuvable.' }
  const unsignedMultiplier = settings?.unsigned_player_cap_multiplier ?? 1.20

  const eventsByPlayer = new Map<number, RosterEvent[]>()
  for (const e of (events ?? []) as { player_id: number; changed_at: string; new_type: string; old_type: string | null }[]) {
    if (!eventsByPlayer.has(e.player_id)) eventsByPlayer.set(e.player_id, [])
    eventsByPlayer.get(e.player_id)!.push({ changedAt: Date.parse(e.changed_at), newType: e.new_type, oldType: e.old_type })
  }
  for (const list of eventsByPlayer.values()) list.sort((a, b) => a.changedAt - b.changedAt)

  const byPlayer = new Map<number, SimRosterEntry>()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const r of (rows ?? []) as any[]) {
    if (r.removed_at && Date.parse(r.removed_at) <= at) continue
    const type = statusAtFromEvents(eventsByPlayer.get(r.player_id), at, r.player_type)
    if (type !== 'actif' && type !== 'reserviste' && type !== 'ltir') continue
    byPlayer.set(r.player_id, toSimRosterEntry(r, type, saison.season, unsignedMultiplier))
  }
  return { roster: [...byPlayer.values()] }
}

/** Points de saison de ces joueurs (tous leurs matchs, pointage du pool) — Simulation. */
export async function loadSeasonPointsAction(saisonId: number, playerIds: number[]): Promise<{
  points: Record<number, { points: number; games: number }>
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { points: {} }
  const ids = [...new Set(playerIds.filter(id => Number.isInteger(id) && id > 0))].slice(0, 120)
  const map = await seasonPointsByPlayer(saisonId, ids)
  return { points: Object.fromEntries(map) }
}

/** Points réellement obtenus par ce pooler cette saison (classement en cache). */
export async function loadRealPointsAction(saisonId: number, poolerId: string): Promise<{ points: number | null }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { points: null }
  const standings = await getStandings(saisonId)
  return { points: standings.find(s => s.poolerId === poolerId)?.totalPoints ?? null }
}

// Poolers autres que l'utilisateur courant — pour le sélecteur de l'onglet Transaction
// (David, 2026-09-14).
export async function listOtherPoolersAction(): Promise<{ poolers: { id: string; name: string }[] }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { poolers: [] }

  const { data } = await supabase.from('poolers').select('id, name').neq('id', user.id).order('name')
  return { poolers: data ?? [] }
}

// Même requête que loadOwnRecrueBankAction (repechage-agents-libres/actions.ts) mais
// paramétrée par poolerId — pour afficher la banque de recrues de l'AUTRE pooler dans l'onglet
// Transaction. Composition de banque déjà visible publiquement sur /poolers/[id], aucun souci
// à la lire pour un autre pooler que soi-même.
export async function loadRecrueBankForPoolerAction(saisonId: number, poolerId: string): Promise<{
  players: { roster_id: number; player_id: number; name: string; position: string | null; cap_number: number; next?: NextSeasonInfo }[]
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { players: [] }

  const { data } = await supabase
    .from('pooler_rosters')
    .select('id, player_id, rookie_type, pool_draft_year, players (first_name, last_name, position, player_contracts (season, cap_number, contract_status, is_elc))')
    .eq('pooler_id', poolerId)
    .eq('pool_season_id', saisonId)
    .eq('player_type', 'recrue')
    .eq('is_active', true)

  const { data: saisonRow } = await supabase.from('pool_seasons').select('season').eq('id', saisonId).single()
  const season = saisonRow?.season as string | undefined

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return {
    players: ((data ?? []) as any[]).map(row => ({
      roster_id: row.id,
      player_id: row.player_id,
      name: `${row.players?.last_name}, ${row.players?.first_name}`,
      position: row.players?.position ?? null,
      cap_number: row.players?.player_contracts?.find((c: any) => c.season === season)?.cap_number ?? 0,
      next: season ? nextInfoOwned(row, season) : undefined,
    })),
  }
}

// ── Scénarios sauvegardés (simulation_scenarios) ────────────────────────────
// RLS admin-only sur la table (même patron que push_subscriptions/transactions) — tout accès
// passe par le client service role ici, après vérification que pooler_id correspond bien à
// l'utilisateur authentifié.

export type ScenarioData = {
  removed: number[]
  added: {
    id: number; first_name: string; last_name: string; position: string | null; cap_number: number
    playerType: 'actif' | 'reserviste' | 'ltir' | 'recrue'; ownerName: string | null; bankEligible?: boolean
    next?: NextSeasonInfo
  }[]
  addedRecrues: { id: number; playerType: 'actif' | 'reserviste' | 'ltir' | 'recrue' }[]
  // Statuts actif/réserviste/ltir choisis pour des joueurs déjà dans l'alignement (David,
  // 2026-09-14 suite) — absent des anciens scénarios sauvegardés avant cet ajout, `?? []`
  // requis chez l'appelant.
  currentTypeOverrides: { playerId: number; playerType: 'actif' | 'reserviste' | 'ltir' | 'recrue' }[]
  // Point de départ de la simulation (David, 2026-12-07) — absent des anciens scénarios : actuel.
  base?: SimBase
  /** Date de l'alignement de départ (référence), gardée même si le simulé part de l'actuel. */
  departDate?: string
  /** Saison des salaires affichés (David, 2026-12-12) — absente des anciens scénarios. */
  salarySeason?: string
  /** Salaires fictifs de la saison suivante : [joueur, montant] (David, 2026-12-14). */
  fictionalCaps?: [number, number][]
}

export type SimBase = { kind: 'current' } | { kind: 'date'; date: string } | { kind: 'empty' }

export async function listScenariosAction(saisonId: number): Promise<{ scenarios: { id: number; name: string; updated_at: string }[] }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { scenarios: [] }

  const admin = createAdminClient()
  const { data } = await admin
    .from('simulation_scenarios')
    .select('id, name, updated_at')
    .eq('pooler_id', user.id)
    .eq('pool_season_id', saisonId)
    .order('updated_at', { ascending: false })

  return { scenarios: data ?? [] }
}

export async function loadScenarioAction(scenarioId: number): Promise<{ error?: string; data?: ScenarioData }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié.' }

  const admin = createAdminClient()
  const { data: row } = await admin.from('simulation_scenarios').select('pooler_id, pool_season_id, data').eq('id', scenarioId).maybeSingle()
  if (!row || row.pooler_id !== user.id) return { error: 'Scénario introuvable.' }

  // Contrats de la saison suivante des joueurs ajoutés : absents des anciens scénarios, et
  // périmés si le joueur a signé depuis la sauvegarde.
  const data = row.data as ScenarioData
  const ids = (data.added ?? []).map(a => a.id)
  if (ids.length > 0) {
    const { data: saison } = await supabase.from('pool_seasons').select('season').eq('id', row.pool_season_id).single()
    if (saison) {
      const next = nextSeasonOf(saison.season)
      const { data: contracts } = await supabase
        .from('player_contracts')
        .select('player_id, season, cap_number, contract_status, is_elc')
        .in('player_id', ids)
        .eq('season', next)
      data.added = data.added.map(a => {
        const fresh = nextInfoFreeAgent(((contracts ?? []) as (SimContract & { player_id: number })[]).filter(c => c.player_id === a.id), next)
        return { ...a, next: { ...fresh, bankEligible: a.next?.bankEligible ?? fresh.bankEligible } }
      })
    }
  }
  return { data }
}

export async function saveScenarioAction(saisonId: number, name: string, data: ScenarioData): Promise<{ error?: string; id?: number }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié.' }

  const trimmed = name.trim()
  if (!trimmed) return { error: 'Donne un nom au scénario.' }

  const admin = createAdminClient()
  const { data: row, error } = await admin
    .from('simulation_scenarios')
    .upsert(
      { pooler_id: user.id, pool_season_id: saisonId, name: trimmed, data, updated_at: new Date().toISOString() },
      { onConflict: 'pooler_id,pool_season_id,name' },
    )
    .select('id')
    .single()
  if (error) return { error: error.message }

  revalidatePath('/simulation')
  return { id: row.id }
}

export async function deleteScenarioAction(scenarioId: number): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié.' }

  const admin = createAdminClient()
  const { data: row } = await admin.from('simulation_scenarios').select('pooler_id').eq('id', scenarioId).maybeSingle()
  if (!row || row.pooler_id !== user.id) return { error: 'Scénario introuvable.' }

  const { error } = await admin.from('simulation_scenarios').delete().eq('id', scenarioId)
  if (error) return { error: error.message }

  revalidatePath('/simulation')
  return {}
}
