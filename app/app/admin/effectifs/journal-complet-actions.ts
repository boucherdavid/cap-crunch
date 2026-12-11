/* eslint-disable @typescript-eslint/no-explicit-any */
// Journal complet des mouvements (David, 2026-12-11) — onglet « Journal complet » de Gestion des
// effectifs : tous les lots de la saison active (table `transactions`), filtrés par dates, auteur,
// pooler et type. Distinct de l'onglet Historique, qui ne montre que les saisies de reconstruction.
import { createAdminClient } from '@/lib/supabase/admin'
import { localMidnightUTC } from '@/lib/dateRanges'
import { classifyTx, type TabKey } from '@/app/journal-transactions/journalCards'
import { JOURNAL_NOTES_GESTION, JOURNAL_NOTES_BALLOTAGE } from '@/lib/transactionJournal'
import { listScheduledMoves, type ScheduledMoveView } from '@/lib/scheduledMoves'

export type JournalAuthor = 'pooler' | 'admin' | 'auto'
export type JournalAuthorDetail = 'echange' | 'ltir' | null

export type FullJournalFilters = {
  from: string      // YYYY-MM-DD, heure de l'Est, inclusif
  to: string        // YYYY-MM-DD, heure de l'Est, inclusif
  author: 'tous' | JournalAuthor
  poolerId: string  // '' = tous
  type: TabKey
}

export type FullJournalEntry = {
  tx: any
  tab: TabKey
  author: JournalAuthor
  authorDetail: JournalAuthorDetail
  authorName: string | null
}

export type FullJournal = {
  scheduled: ScheduledMoveView[]
  entries: FullJournalEntry[]
  truncated: boolean
  poolers: { id: string; name: string }[]
  season: string | null
}

export const FULL_JOURNAL_LIMIT = 500
const DEFAULT_DAYS = 7
const DAY_MS = 86_400_000
// Écart toléré entre la date effective d'un lot et la demande de LTIR qu'il applique : la date
// effective est fixée à la soumission, l'approbation vient plus tard.
const LTIR_MATCH_MARGIN_MS = DAY_MS

const AUTHORS = ['tous', 'pooler', 'admin', 'auto'] as const
const TYPES: TabKey[] = ['tous', 'echanges', 'ballotage', 'signatures', 'ltir', 'gestion']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function todayET(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
}

function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function parseFullJournalFilters(sp: Record<string, string | undefined>): FullJournalFilters {
  const to = sp.au && DATE_RE.test(sp.au) ? sp.au : todayET()
  let from = sp.du && DATE_RE.test(sp.du) ? sp.du : shiftDay(to, -(DEFAULT_DAYS - 1))
  if (from > to) from = to
  const author = (AUTHORS as readonly string[]).includes(sp.auteur ?? '') ? sp.auteur as FullJournalFilters['author'] : 'tous'
  const type = TYPES.includes(sp.type as TabKey) ? sp.type as TabKey : 'tous'
  return { from, to, author, poolerId: sp.pooler ?? '', type }
}

export async function loadFullJournal(filters: FullJournalFilters): Promise<FullJournal> {
  const db = createAdminClient()
  const [{ data: season }, { data: poolers }] = await Promise.all([
    db.from('pool_seasons').select('id, season').eq('is_active', true).eq('is_playoff', false).maybeSingle(),
    db.from('poolers').select('id, name, is_admin').order('name'),
  ])
  const poolerList = (poolers ?? []) as { id: string; name: string; is_admin: boolean }[]
  const base = { poolers: poolerList.map(p => ({ id: p.id, name: p.name })), season: (season?.season as string) ?? null }
  if (!season) return { ...base, scheduled: [], entries: [], truncated: false }

  const fromIso = localMidnightUTC(filters.from).toISOString()
  const toIso = localMidnightUTC(shiftDay(filters.to, 1)).toISOString()

  const [{ data: txs }, { data: ltirReqs }, scheduled] = await Promise.all([
    db.from('transactions')
      .select(`
        id, notes, created_at, created_by, override_note,
        transaction_items (
          id, action_type, old_player_type, new_player_type, from_pooler_id, to_pooler_id, player_id,
          from_pooler:poolers!from_pooler_id (name),
          to_pooler:poolers!to_pooler_id (name),
          players (id, nhl_id, first_name, last_name, position, teams (code)),
          pick:pool_draft_picks!pick_id (round, pool_seasons (season), original_owner:poolers!original_owner_id (name))
        )
      `)
      .eq('pool_season_id', season.id)
      .gte('created_at', fromIso)
      .lt('created_at', toIso)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(FULL_JOURNAL_LIMIT + 1),
    // Demandes de LTIR approuvées : le lot qui les applique est écrit au nom de l'admin qui
    // approuve, mais c'est le pooler qui l'a demandé.
    db.from('ltir_requests')
      .select('pooler_id, ltir_player_id, submitted_at, effective_at, decided_at')
      .eq('pool_season_id', season.id)
      .eq('status', 'approved'),
    // Changements programmés : en attente et résolus des 7 derniers jours, tous les poolers.
    listScheduledMoves({ saisonId: season.id as number }),
  ])

  const truncated = (txs ?? []).length > FULL_JOURNAL_LIMIT
  const rows = (txs ?? []).slice(0, FULL_JOURNAL_LIMIT)
  const nameById = new Map(poolerList.map(p => [p.id, p.name]))
  const adminIds = new Set(poolerList.filter(p => p.is_admin).map(p => p.id))

  function fromLtirRequest(tx: any): string | null {
    const t = new Date(tx.created_at).getTime()
    for (const r of (ltirReqs ?? []) as any[]) {
      const hit = (tx.transaction_items ?? []).some((i: any) =>
        i.player_id === r.ltir_player_id && (i.from_pooler_id === r.pooler_id || i.to_pooler_id === r.pooler_id))
      if (!hit) continue
      if (r.effective_at && new Date(r.effective_at).getTime() === t) return r.pooler_id
      const start = new Date(r.submitted_at).getTime() - LTIR_MATCH_MARGIN_MS
      const end = new Date(r.decided_at ?? r.submitted_at).getTime() + LTIR_MATCH_MARGIN_MS
      if (t >= start && t <= end) return r.pooler_id
    }
    return null
  }

  const entries: FullJournalEntry[] = []
  for (const tx of rows) {
    const items = tx.transaction_items ?? []
    const tab = classifyTx(items, tx.notes ?? null)
    let author: JournalAuthor
    let authorDetail: JournalAuthorDetail = null
    let authorName: string | null = null
    // Lot de Gestion d'effectifs reconstitué (backfill_journal_gestion.py) : sans auteur parce que
    // roster_change_log.changed_by est vide quand l'admin agit — donc fait par un admin.
    const adminBatchWithoutAuthor = !tx.created_by && [JOURNAL_NOTES_GESTION, JOURNAL_NOTES_BALLOTAGE].includes(tx.notes)
    if (tab === 'echanges' && !tx.created_by) {
      author = 'pooler'; authorDetail = 'echange'
    } else if (!tx.created_by && !adminBatchWithoutAuthor) {
      author = 'auto'
    } else if (adminBatchWithoutAuthor || adminIds.has(tx.created_by)) {
      const requester = fromLtirRequest(tx)
      if (requester) {
        author = 'pooler'; authorDetail = 'ltir'; authorName = nameById.get(requester) ?? null
      } else {
        author = 'admin'; authorName = tx.created_by ? nameById.get(tx.created_by) ?? null : null
      }
    } else {
      author = 'pooler'; authorName = nameById.get(tx.created_by) ?? null
    }

    if (filters.author !== 'tous' && author !== filters.author) continue
    if (filters.type !== 'tous' && tab !== filters.type) continue
    if (filters.poolerId && !items.some((i: any) => i.from_pooler_id === filters.poolerId || i.to_pooler_id === filters.poolerId)) continue
    entries.push({ tx, tab, author, authorDetail, authorName })
  }

  const scheduledShown = filters.poolerId ? scheduled.filter(m => m.poolerId === filters.poolerId) : scheduled
  return { ...base, scheduled: scheduledShown, entries, truncated }
}
