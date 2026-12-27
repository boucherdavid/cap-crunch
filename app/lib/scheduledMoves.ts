// Changements programmés de Gestion d'effectifs (David, 2026-12-11) — table scheduled_roster_moves.
// Un lot de changements de statut actif ↔ réserviste, programmé pour une date à venir (au plus
// app_settings.scheduled_moves_max_days jours) et appliqué ce jour-là à 8 h ET (avant les matchs),
// avec les mêmes règles qu'une soumission (runRosterBatch). Exécution : tâche de nuit Vercel
// (/api/cron/scheduled-moves) et rattrapage au chargement de l'accueil et de Gestion d'effectifs.
// Module serveur sans 'use server' : les Server Actions sont dans gestion-effectifs/scheduled-actions.ts.
import { createAdminClient } from '@/lib/supabase/admin'
import { unstable_cache } from 'next/cache'
import { runRosterBatch } from '@/lib/rosterBatch'
import { getEffectiveCap } from '@/lib/capUtils'
import { validateRosterLimits } from '@/lib/rosterLimits'
import { isRookieProtected, hasSignedContract, NO_CONTRACT_ERROR, type RookieTag } from '@/lib/rookieProtection'
import { REACTIVATION_DELAY_FILTER, isReactivationLocked, reactivationUnlockDay } from '@/lib/reactivationDelay'
import { sendPushToUser, sendPushToAdmins } from '@/lib/push'
import { sendEmailToIds, escapeHtml } from '@/lib/email'
import { emailLinkHtml } from '@/lib/siteUrl'
import type { BatchActionInput } from '@/app/gestion-effectifs/actions'

type Db = ReturnType<typeof createAdminClient>

// Statuts programmables : actif, réserviste et banque de recrues (recrue encore protégée —
// David, 2026-12-11, ajout des recrues le même jour).
export type ScheduledType = 'actif' | 'reserviste' | 'recrue'

export type ScheduledItem = {
  entryId: number
  playerId: number
  oldType: ScheduledType
  newType: ScheduledType
}

export type ScheduledMoveView = {
  id: number
  poolerId: string
  poolerName: string
  effectiveDate: string
  status: 'pending' | 'applying' | 'applied' | 'cancelled' | 'failed'
  resultMessage: string | null
  createdAt: string
  resolvedAt: string | null
  items: (ScheduledItem & { playerName: string; position: string | null; teamCode: string | null })[]
}

export const DEFAULT_SCHEDULED_MOVES_MAX_DAYS = 7
const MOUVEMENTS_PATH = '/gestion-effectifs'
const STATUS_LABEL: Record<string, string> = { actif: 'actif', reserviste: 'réserviste', recrue: 'en banque de recrues' }
const SCHEDULABLE = new Set<string>(['actif', 'reserviste', 'recrue'])

export function todayET(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
}

export function addDaysISO(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** « samedi 13 déc. » */
export function formatScheduledDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-CA', {
    timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short',
  })
}

export async function fetchScheduledMovesMaxDays(db: Db = createAdminClient()): Promise<number> {
  const { data, error } = await db.from('app_settings').select('scheduled_moves_max_days').eq('id', 1).maybeSingle()
  if (error) return DEFAULT_SCHEDULED_MOVES_MAX_DAYS
  const n = Number((data as { scheduled_moves_max_days?: number } | null)?.scheduled_moves_max_days)
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_SCHEDULED_MOVES_MAX_DAYS
}

/** Changements de statut actif / réserviste / banque de recrues seulement ; une entrée par joueur. */
export function itemsFromActions(actions: BatchActionInput[]): { entryId: number; newType: ScheduledType }[] | null {
  const out: { entryId: number; newType: ScheduledType }[] = []
  for (const a of actions) {
    if (a.type !== 'change_status') return null
    for (const [id, t] of [[a.entry1Id, a.newType1], [a.entry2Id, a.newType2]] as const) {
      if (!id && !t) continue
      if (!id || !t || !SCHEDULABLE.has(t)) return null
      if (out.some(o => o.entryId === id)) return null
      out.push({ entryId: id, newType: t })
    }
  }
  return out.length > 0 ? out : null
}

type RosterRow = {
  id: number; player_id: number; player_type: string; rookie_type: RookieTag; pool_draft_year: number | null
  players: { first_name: string; last_name: string; position: string | null; player_contracts: { season: string; cap_number: number | null; contract_status: string | null; is_elc: boolean | null }[] | null } | null
}

async function loadRoster(db: Db, poolerId: string, saisonId: number): Promise<RosterRow[]> {
  const { data } = await db
    .from('pooler_rosters')
    .select('id, player_id, player_type, rookie_type, pool_draft_year, players (first_name, last_name, position, player_contracts (season, cap_number, contract_status, is_elc))')
    .eq('pooler_id', poolerId)
    .eq('pool_season_id', saisonId)
    .eq('is_active', true)
  return (data ?? []) as unknown as RosterRow[]
}

function nameOf(r: RosterRow | undefined): string {
  return r?.players ? `${r.players.first_name} ${r.players.last_name}` : 'Un joueur'
}

/**
 * Dernière désactivation (réserve, LTIR, banque) de chaque joueur, pour le délai de réactivation.
 * Lecture bornée par pooler, saison et joueurs (index pooler_id, pool_season_id).
 */
async function lastDeactivations(db: Db, poolerId: string, saisonId: number, playerIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (playerIds.length === 0) return out
  const { data } = await db
    .from('roster_change_log')
    .select('player_id, changed_at')
    .eq('pooler_id', poolerId)
    .eq('pool_season_id', saisonId)
    .in('player_id', playerIds)
    .or(REACTIVATION_DELAY_FILTER)
    .order('changed_at', { ascending: false })
  for (const e of data ?? []) if (!out.has(e.player_id as number)) out.set(e.player_id as number, e.changed_at as string)
  return out
}

/**
 * Valide un lot à programmer pour `effectiveDate` : alignement projeté (actuel + lots en attente
 * plus tôt + ce lot) conforme 12/6/2 et plafond, et délai de réactivation respecté à cette date.
 * Mêmes vérifications que l'exécution (applyScheduledMove), pour qu'un lot accepté ne soit refusé
 * que si l'alignement change d'ici là. L'admin n'est pas bloqué (comme dans Gestion d'effectifs).
 */
export async function validateSchedule(args: {
  db: Db; poolerId: string; saisonId: number; effectiveDate: string
  wanted: { entryId: number; newType: ScheduledType }[]
  isAdmin: boolean
  /** Modification d'un lot existant (David, 2026-12-27) : ce lot est ignoré dans les lots plus tôt. */
  excludeId?: number
}): Promise<{ error?: string; items?: ScheduledItem[] }> {
  const { db, poolerId, saisonId, effectiveDate, wanted, isAdmin, excludeId } = args
  const [{ data: saison }, rows, { data: earlier }, { data: settings }] = await Promise.all([
    db.from('pool_seasons').select('season, pool_cap, delai_reactivation_jours').eq('id', saisonId).single(),
    loadRoster(db, poolerId, saisonId),
    db.from('scheduled_roster_moves').select('id, effective_date, items')
      .eq('pooler_id', poolerId).eq('pool_season_id', saisonId).eq('status', 'pending')
      .lt('effective_date', effectiveDate).order('effective_date'),
    db.from('app_settings').select('unsigned_player_cap_multiplier').eq('id', 1).maybeSingle(),
  ])
  if (!saison) return { error: 'Saison introuvable.' }
  const byId = new Map(rows.map(r => [r.id, r]))

  // Statut projeté de chaque joueur après les lots déjà programmés plus tôt.
  const projected = new Map(rows.map(r => [r.id, r.player_type]))
  const scheduledDeact = new Map<number, string>()  // playerId → date de mise en réserve programmée
  for (const lot of (earlier ?? []) as { id: number; effective_date: string; items: ScheduledItem[] }[]) {
    if (lot.id === excludeId) continue
    for (const it of lot.items) {
      if (!projected.has(it.entryId)) continue
      projected.set(it.entryId, it.newType)
      if (it.newType !== 'actif') scheduledDeact.set(it.playerId, `${lot.effective_date}T12:00:00Z`)
    }
  }

  const items: ScheduledItem[] = []
  for (const w of wanted) {
    const r = byId.get(w.entryId)
    if (!r) return { error: 'Un des joueurs n\'est plus dans cet alignement.' }
    const current = projected.get(w.entryId)
    if (!current || !SCHEDULABLE.has(current)) {
      return { error: `${nameOf(r)} n'est ni actif, ni réserviste, ni en banque de recrues à cette date : son statut ne peut pas être programmé.` }
    }
    if (current === w.newType) return { error: `${nameOf(r)} sera déjà ${STATUS_LABEL[current]} à cette date.` }
    // Retour en banque : seulement une recrue encore protégée (même règle que Gestion d'effectifs).
    if (w.newType === 'recrue' && !isRookieProtected(r.rookie_type, r.pool_draft_year, r.players?.player_contracts, saison.season)) {
      return { error: `${nameOf(r)} n'est plus protégé : il ne peut plus retourner dans la banque de recrues.` }
    }
    // Sortie de la banque : un contrat LNH pour la saison est requis.
    if (current === 'recrue' && !hasSignedContract(r.players?.player_contracts, saison.season)) {
      return { error: NO_CONTRACT_ERROR(nameOf(r), saison.season) }
    }
    items.push({ entryId: r.id, playerId: r.player_id, oldType: current as ScheduledType, newType: w.newType })
  }

  if (!isAdmin) {
    const delai = Number(saison.delai_reactivation_jours ?? 3)
    const reactivated = items.filter(i => i.newType === 'actif')
    if (delai > 0 && reactivated.length > 0) {
      const last = await lastDeactivations(db, poolerId, saisonId, reactivated.map(i => i.playerId))
      const asOf = new Date(`${effectiveDate}T12:00:00Z`)
      for (const it of reactivated) {
        const candidates = [last.get(it.playerId), scheduledDeact.get(it.playerId)].filter(Boolean) as string[]
        const since = candidates.sort().at(-1)
        if (since && isReactivationLocked(since, delai, asOf)) {
          const unlock = formatScheduledDay(reactivationUnlockDay(since, delai))
          return { error: `${nameOf(byId.get(it.entryId))} ne pourra pas redevenir actif avant le ${unlock} (délai de réactivation de ${delai} jours).` }
        }
      }
    }

    const multiplier = Number(settings?.unsigned_player_cap_multiplier ?? 1.2)
    for (const it of items) projected.set(it.entryId, it.newType)
    const entries = rows.map(r => ({
      player_type: projected.get(r.id) ?? r.player_type,
      position: r.players?.position ?? null,
      capNumber: getEffectiveCap(r.players?.player_contracts, saison.season, multiplier).cap,
    }))
    const limitError = validateRosterLimits(entries, Number(saison.pool_cap ?? 0))
    if (limitError) return { error: `Alignement non conforme à cette date : ${limitError}` }
  }
  return { items }
}

/**
 * Mouvement immédiat réussi : annule les lots en attente de ce pooler qui touchent un des joueurs
 * du mouvement (David, 2026-12-11). Retourne le nombre de lots annulés.
 */
export async function cancelScheduledMovesTouchedBy(
  poolerId: string, saisonId: number, actions: BatchActionInput[], actorId?: string,
): Promise<number> {
  const db = createAdminClient()
  const { data: pending, error } = await db.from('scheduled_roster_moves')
    .select('id, effective_date, items')
    .eq('pooler_id', poolerId).eq('pool_season_id', saisonId).eq('status', 'pending')
  if (error || !pending || pending.length === 0) return 0

  const entryIds = new Set<number>()
  const playerIds = new Set<number>()
  for (const a of actions) {
    for (const id of [a.entry1Id, a.entry2Id, a.ltirEntryId, a.returnLtirEntryId, a.deactivateActifId, a.releaseEntryId]) {
      if (id) entryIds.add(id)
    }
    if (a.newPlayerId) playerIds.add(a.newPlayerId)
  }
  if (entryIds.size > 0) {
    const { data } = await db.from('pooler_rosters').select('player_id').in('id', [...entryIds])
    for (const r of data ?? []) playerIds.add(r.player_id as number)
  }

  let cancelled = 0
  for (const lot of pending as { id: number; effective_date: string; items: ScheduledItem[] }[]) {
    if (!lot.items.some(i => entryIds.has(i.entryId) || playerIds.has(i.playerId))) continue
    const { data: done } = await db.from('scheduled_roster_moves')
      .update({ status: 'cancelled', resolved_at: new Date().toISOString(), result_message: 'Annulé : un mouvement immédiat touchait un de ces joueurs.' })
      .eq('id', lot.id).eq('status', 'pending').select('id')
    if (!done || done.length === 0) continue
    cancelled++
    if (actorId && actorId !== poolerId) {
      await sendPushToUser(poolerId, {
        title: 'Cap Crunch — Changement programmé annulé',
        body: `Ton changement programmé du ${formatScheduledDay(lot.effective_date)} a été annulé : un mouvement fait par l'admin touchait un de ces joueurs.`,
        url: MOUVEMENTS_PATH,
      }).catch(() => {})
    }
  }
  return cancelled
}

/** Lots d'un pooler (en attente + résolus des 7 derniers jours), ou de tous les poolers (admin). */
export async function listScheduledMoves(args: { poolerId?: string; saisonId: number; pendingOnly?: boolean }): Promise<ScheduledMoveView[]> {
  const db = createAdminClient()
  let q = db.from('scheduled_roster_moves')
    // Pas de jointure poolers!pooler_id : la table n'a pas de clé étrangère, PostgREST refuse
    // l'embarquement et la liste revenait toujours vide (corrigé le 2026-12-27).
    .select('id, pooler_id, effective_date, items, status, result_message, created_at, resolved_at')
    .eq('pool_season_id', args.saisonId)
  if (args.poolerId) q = q.eq('pooler_id', args.poolerId)
  q = args.pendingOnly
    ? q.eq('status', 'pending')
    : q.or(`status.eq.pending,status.eq.applying,resolved_at.gte.${new Date(Date.now() - 7 * 86_400_000).toISOString()}`)
  const { data, error } = await q.order('effective_date').order('id')
  if (error || !data) {
    if (error) console.error('listScheduledMoves', error.message)
    return []
  }

  const poolerIds = [...new Set(data.map(l => l.pooler_id as string))]
  const poolerNames = new Map<string, string>()
  if (poolerIds.length > 0) {
    const { data: ps } = await db.from('poolers').select('id, name').in('id', poolerIds)
    for (const p of ps ?? []) poolerNames.set(p.id as string, p.name as string)
  }

  const playerIds = [...new Set(data.flatMap(l => (l.items as ScheduledItem[]).map(i => i.playerId)))]
  const players = new Map<number, { first_name: string; last_name: string; position: string | null; teams: { code: string } | null }>()
  if (playerIds.length > 0) {
    const { data: ps } = await db.from('players').select('id, first_name, last_name, position, teams (code)').in('id', playerIds)
    for (const p of (ps ?? []) as unknown as ({ id: number } & { first_name: string; last_name: string; position: string | null; teams: { code: string } | null })[]) {
      players.set(p.id, p)
    }
  }
  return data.map(l => ({
    id: l.id as number,
    poolerId: l.pooler_id as string,
    poolerName: poolerNames.get(l.pooler_id as string) ?? '?',
    effectiveDate: l.effective_date as string,
    status: l.status as ScheduledMoveView['status'],
    resultMessage: (l.result_message as string | null) ?? null,
    createdAt: l.created_at as string,
    resolvedAt: (l.resolved_at as string | null) ?? null,
    items: (l.items as ScheduledItem[]).map(i => {
      const p = players.get(i.playerId)
      return {
        ...i,
        playerName: p ? `${p.last_name}, ${p.first_name}` : '?',
        position: p?.position ?? null,
        teamCode: p?.teams?.code ?? null,
      }
    }),
  }))
}

async function notifyResult(db: Db, lot: { pooler_id: string; effective_date: string }, ok: boolean, message: string | null) {
  const day = formatScheduledDay(lot.effective_date)
  if (ok) {
    await sendPushToUser(lot.pooler_id, {
      title: 'Cap Crunch — Changement programmé appliqué',
      body: `Ton changement programmé du ${day} a été appliqué.`,
      url: MOUVEMENTS_PATH,
    }).catch(() => {})
    return
  }
  const { data: who } = await db.from('poolers').select('name').eq('id', lot.pooler_id).maybeSingle()
  const title = 'Cap Crunch — Changement programmé refusé'
  const poolerBody = `Ton changement programmé du ${day} n'a pas pu s'appliquer : ${message ?? 'erreur inconnue'}. Ton alignement n'a pas changé.`
  const adminBody = `Le changement programmé du ${day} de ${who?.name ?? 'un pooler'} n'a pas pu s'appliquer : ${message ?? 'erreur inconnue'}.`
  const { data: admins } = await db.from('poolers').select('id').eq('is_admin', true)
  const adminIds = (admins ?? []).map(a => a.id as string).filter(id => id !== lot.pooler_id)
  await Promise.allSettled([
    sendPushToUser(lot.pooler_id, { title, body: poolerBody, url: MOUVEMENTS_PATH }),
    sendEmailToIds([lot.pooler_id], { subject: title, html: `<p>${escapeHtml(poolerBody)}</p>${emailLinkHtml(MOUVEMENTS_PATH)}` }),
    sendPushToAdmins({ title, body: adminBody, url: '/admin/effectifs?tab=journal' }, lot.pooler_id),
    sendEmailToIds(adminIds, { subject: title, html: `<p>${escapeHtml(adminBody)}</p>${emailLinkHtml('/admin/effectifs?tab=journal')}` }),
  ])
}

type DueLot = { id: number; pool_season_id: number; pooler_id: string; effective_date: string; items: ScheduledItem[]; created_by: string }

async function applyScheduledMove(db: Db, lot: DueLot): Promise<void> {
  const fail = async (message: string) => {
    await db.from('scheduled_roster_moves')
      .update({ status: 'failed', resolved_at: new Date().toISOString(), result_message: message })
      .eq('id', lot.id)
    await notifyResult(db, lot, false, message)
  }

  const { data: creator } = await db.from('poolers').select('is_admin').eq('id', lot.created_by).maybeSingle()
  const isAdmin = !!creator?.is_admin

  // Même validation qu'à la programmation, sur l'alignement d'aujourd'hui : l'alignement a pu
  // changer depuis (échange, libération, LTIR). Rien n'est écrit si elle échoue.
  const rows = await loadRoster(db, lot.pooler_id, lot.pool_season_id)
  const byId = new Map(rows.map(r => [r.id, r]))
  for (const it of lot.items) {
    const r = byId.get(it.entryId)
    if (!r) return fail('un des joueurs n\'est plus dans ton alignement')
    if (r.player_type !== it.oldType) return fail(`${nameOf(r)} n'est plus ${STATUS_LABEL[it.oldType] ?? it.oldType}`)
  }
  const check = await validateSchedule({
    db, poolerId: lot.pooler_id, saisonId: lot.pool_season_id, effectiveDate: lot.effective_date,
    wanted: lot.items.map(i => ({ entryId: i.entryId, newType: i.newType })), isAdmin,
  })
  if (check.error) return fail(check.error.replace(/\.$/, ''))

  const deferred: Promise<unknown>[] = []
  // Sorties des actifs d'abord, puis entrées : même ordre qu'un panier habituel.
  const ordered = [...lot.items].sort((a, b) => (a.newType === 'actif' ? 1 : 0) - (b.newType === 'actif' ? 1 : 0))
  const result = await runRosterBatch(
    { id: lot.created_by, isAdmin },
    {
      poolerId: lot.pooler_id,
      saisonId: lot.pool_season_id,
      actions: ordered.map(i => ({ type: 'change_status', entry1Id: i.entryId, newType1: i.newType })),
      forcedDate: lot.effective_date,
    },
    { asOf: new Date(`${lot.effective_date}T12:00:00Z`), defer: fn => { deferred.push(fn().catch(() => {})) } },
  )
  await Promise.allSettled(deferred)
  if (result.error) return fail(result.error.replace(/\.$/, ''))

  await db.from('scheduled_roster_moves')
    .update({ status: 'applied', resolved_at: new Date().toISOString(), result_message: result.warning ?? null })
    .eq('id', lot.id)
  await notifyResult(db, lot, true, null)
}

/**
 * Applique les lots dont la date est arrivée. Chaque lot est réservé par une mise à jour
 * conditionnelle (pending → applying) : la tâche de nuit et un rattrapage simultané ne
 * l'appliquent jamais deux fois. Retourne le nombre de lots traités.
 */
export async function applyDueScheduledMoves(): Promise<number> {
  const db = createAdminClient()
  const { data: due, error } = await db.from('scheduled_roster_moves')
    .select('id')
    .eq('status', 'pending')
    .lte('effective_date', todayET())
    .order('effective_date').order('id')
    .limit(50)
  if (error || !due || due.length === 0) return 0

  let count = 0
  for (const { id } of due) {
    const { data: claimed } = await db.from('scheduled_roster_moves')
      .update({ status: 'applying' })
      .eq('id', id).eq('status', 'pending')
      .select('id, pool_season_id, pooler_id, effective_date, items, created_by')
    const lot = claimed?.[0] as DueLot | undefined
    if (!lot) continue
    try {
      await applyScheduledMove(db, lot)
    } catch (e) {
      console.error('[scheduledMoves]', e)
      await db.from('scheduled_roster_moves')
        .update({ status: 'failed', resolved_at: new Date().toISOString(), result_message: 'Erreur inattendue à l\'application.' })
        .eq('id', id).eq('status', 'applying')
    }
    count++
  }
  return count
}

// Rattrapage au chargement (accueil, Gestion d'effectifs) : au plus une vérification par
// 10 minutes pour tout le site (cache de données Vercel), clé du jour — un nouveau jour vérifie
// tout de suite. Aucun lot ne devient dû en cours de journée (date minimale = demain).
const hasDueScheduledMoves = (day: string) => unstable_cache(async (): Promise<boolean> => {
  const { count, error } = await createAdminClient().from('scheduled_roster_moves')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending')
    .lte('effective_date', day)
  return !error && (count ?? 0) > 0
}, ['scheduled-moves-due', day], { revalidate: 600 })()

export async function applyDueScheduledMovesIfAny(): Promise<void> {
  try {
    if (await hasDueScheduledMoves(todayET())) await applyDueScheduledMoves()
  } catch (e) {
    console.error('[scheduledMoves] rattrapage', e)
  }
}
