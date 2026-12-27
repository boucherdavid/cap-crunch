'use client'

import { useState, useEffect, useMemo, useRef, useTransition } from 'react'
import MovementHistoryPanel from '@/components/MovementHistoryPanel'
import RosterPreview from './RosterPreview'
import { formatEndOfDayDeadline, hoursLeft } from '@/lib/deadlineFormat'
import { TodoPills } from '@/components/PoolerTodoIndicator'
import { markBallotageSeen, refreshPoolerTodo, usePoolerTodo, onScheduledMovesChanged } from '@/components/usePoolerTodo'
import BallotageTab from './BallotageTab'
import { renounceAwardedWaiverClaimAction } from './waiver-actions'
import TradeOffersTab, { type TradeDraft, type TradePrefill } from './TradeOffersTab'
import {
  getPoolerRosterAction,
  searchPlayersAction,
  getSigningCountsAction,
  getAwardedWaiverClaimsAction,
  getStartedTeamsOnDateAction,
  submitBatchAction,
} from './actions'
import {
  submitLtirRequestAction,
  cancelLtirRequestAction,
  getPendingLtirRequestsAction,
  getLtirReturnWatchesAction,
} from './ltir-actions'
import { isReactivationLocked, formatUnlockDay } from '@/lib/reactivationDelay'
import type { LtirRequestView } from '@/lib/ltirRequests'
import { fmtLtirEffective } from '@/lib/ltirEffective'
import {
  scheduleMovesAction, cancelScheduledMoveAction, listScheduledMovesAction, getScheduleWindowAction,
  type ScheduleWindow,
} from './scheduled-actions'
import type { ScheduledMoveView } from '@/lib/scheduledMoves'
import type { LtirReturnWatchView } from '@/lib/ltirReturns'
import BenchBadge from '@/components/BenchBadge'
import type {
  ActionType,
  RosterEntry,
  RosterForPooler,
  RosterStatus,
  PlayerSearchResult,
  BatchActionInput,
  SigningCounts,
  AwardedClaim,
} from './actions'

// ─── Types ────────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<RosterStatus, string> = { actif: 'Actif', reserviste: 'Réserviste', recrue: 'Recrue' }
const STATUS_SHORT: Record<RosterStatus, string> = { actif: 'ACT', reserviste: 'RÉS', recrue: 'REC' }

type CartItem = {
  localId: string
  type: ActionType
  label: string
  entry1?: RosterEntry
  newType1?: RosterStatus
  entry2?: RosterEntry
  newType2?: RosterStatus
  ltirEntry?: RosterEntry
  returnLtirEntry?: RosterEntry
  deactivateActifEntry?: RosterEntry
  deactivateNewType?: 'reserviste' | 'ltir' | 'recrue'
  returnNewType?: 'actif' | 'reserviste'
  releaseEntry?: RosterEntry
  newPlayerEntry?: RosterEntry
  newPlayerType?: 'actif' | 'reserviste' | 'recrue'
  newPlayerId?: number
  waiverClaimId?: number
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function todayLocal() {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto' }).format(new Date())
}

function entryLabel(e: RosterEntry) {
  const meta = [e.position, e.teamCode].filter(Boolean).join(', ')
  const injuryTag = e.injury ? (e.injury.backInAction ? ' — de retour au jeu' : e.injury.eligible ? ' 🩹 admissible LTIR' : ' 🩹 blessé') : ''
  const ahlTag = e.ahlTeamName ? ' — AHL' : ''
  const benchTag = e.benchGames ? ` — laissé de côté (${e.benchGames} m.)` : ''
  return `${e.lastName}, ${e.firstName}${meta ? ` (${meta})` : ''}${injuryTag}${ahlTag}${benchTag}`
}

function capFmt(n: number | null) {
  if (!n) return '—'
  return new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(n)
}

function posCategory(pos: string | null): 'F' | 'D' | 'G' {
  if (!pos) return 'F'
  const p = pos.toUpperCase()
  if (p === 'G') return 'G'
  if (p.includes('D')) return 'D'
  return 'F'
}

// `asOf` : date d'un changement programmé (David, 2026-12-11) — le délai est jugé à cette date.
function isLocked(entry: RosterEntry | undefined, delaiJours: number, asOf?: Date): boolean {
  if (!entry?.lastDeactivatedAt) return false
  if (asOf) return isReactivationLocked(entry.lastDeactivatedAt, delaiJours, asOf)
  if (entry.undoableToday) return false
  return isReactivationLocked(entry.lastDeactivatedAt, delaiJours)
}

function unlockDate(entry: RosterEntry | undefined, delaiJours: number): string {
  if (!entry?.lastDeactivatedAt) return ''
  return formatUnlockDay(entry.lastDeactivatedAt, delaiJours)
}

type StatusMove = { entry: RosterEntry; to: string }

// Réactivations encore bloquées par le délai, une fois les exceptions appliquées (David,
// 2026-10-08) — même règle que submitBatchAction, qui reste la source de vérité : un poste actif
// déjà vacant (ex : après une mise sur LTIR approuvée) ou un actif blessé désactivé dans le même
// lot permet chacun de réactiver un joueur verrouillé. `moves` = panier puis formulaire en cours.
function blockedReactivations(roster: RosterForPooler | null, moves: StatusMove[], delaiJours: number, ballotageCount = 0, asOf?: Date): Set<number> {
  const blocked = new Set<number>()
  if (!roster) return blocked
  // Changement programmé : délai jugé à sa date, sans les exceptions (blessé, poste vacant,
  // ballotage), qui dépendent de l'alignement de ce jour-là — même règle que lib/scheduledMoves.ts.
  if (asOf) {
    for (const m of moves) if (m.to === 'actif' && isLocked(m.entry, delaiJours, asOf)) blocked.add(m.entry.id)
    return blocked
  }
  const base = new Map<number, RosterEntry>()
  for (const e of [...roster.actifs, ...roster.reservistes, ...roster.ltir, ...roster.recrues]) base.set(e.id, e)
  const holes = { F: 12, D: 6, G: 2 }
  for (const e of roster.actifs) holes[posCategory(e.position)]--
  const injuredOutIds = new Set<number>()
  for (const m of moves) {
    const b = base.get(m.entry.id)
    if (m.to === 'ltir' && b?.playerType === 'actif') injuredOutIds.add(b.id)  // mise sur LTIR : compte toujours
    else if (m.to !== 'actif' && b?.playerType === 'actif' && b.injury && !b.injury.backInAction) injuredOutIds.add(b.id)
  }
  let injuredOut = injuredOutIds.size
  // Lot qui complète un ballotage : un joueur verrouillé réactivable par joueur réclamé ajouté.
  let ballotageLeft = ballotageCount
  for (const m of moves) {
    if (m.to !== 'actif' || !isLocked(m.entry, delaiJours)) continue
    const cat = posCategory(m.entry.position)
    if (holes[cat] > 0) holes[cat]--
    else if (injuredOut > 0) injuredOut--
    else if (ballotageLeft > 0) ballotageLeft--
    else blocked.add(m.entry.id)
  }
  return blocked
}

// Mise sur LTIR sans approbation (David, 2026-12-20) : joueur admissible en ce moment (badge vert).
function isLtirDirect(item: CartItem): boolean {
  return (item.type === 'ltir' || item.type === 'ltir_sign')
    && !!item.ltirEntry?.injury?.eligible && !item.ltirEntry.injury.backInAction
}

function cartMoves(cart: CartItem[]): StatusMove[] {
  const moves: StatusMove[] = []
  for (const item of cart) {
    if (item.type === 'change_status') {
      if (item.entry1 && item.newType1) moves.push({ entry: item.entry1, to: item.newType1 })
      if (item.entry2 && item.newType2) moves.push({ entry: item.entry2, to: item.newType2 })
    } else if (item.type === 'return_ltir') {
      if (item.returnLtirEntry) moves.push({ entry: item.returnLtirEntry, to: item.returnNewType ?? 'actif' })
      if (item.deactivateActifEntry) moves.push({ entry: item.deactivateActifEntry, to: item.deactivateNewType ?? 'reserviste' })
    } else if ((item.type === 'ltir' || item.type === 'ltir_sign') && item.ltirEntry) {
      moves.push({ entry: item.ltirEntry, to: 'ltir' })
    }
  }
  return moves
}

// Recrue de banque sans contrat LNH signé pour la saison (David, 2026-10-14) — reste en banque.
// Même règle que hasSignedContract (lib/rookieProtection.ts), revérifiée par le serveur.
function isUnsignedRecrue(entry: RosterEntry | undefined): boolean {
  return !!entry && entry.playerType === 'recrue' && (entry.capNumber == null || entry.isEstimatedCap)
}

// Statuts atteignables depuis le statut courant d'une entrée — exclut le statut courant,
// 'recrue' si le joueur n'est plus protégé, et toute sortie de banque pour une recrue sans contrat.
function allowedNewStatuses(entry: RosterEntry | undefined): RosterStatus[] {
  if (!entry) return []
  if (isUnsignedRecrue(entry)) return []
  const all: RosterStatus[] = ['actif', 'reserviste', 'recrue']
  return all.filter(s => s !== entry.playerType && (s !== 'recrue' || entry.recrueEligible))
}

function projectRoster(roster: RosterForPooler, cart: CartItem[]): RosterForPooler {
  const map = new Map<number, RosterEntry>()
  for (const e of [...roster.actifs, ...roster.reservistes, ...roster.ltir, ...roster.recrues]) {
    map.set(e.id, { ...e })
  }
  let fakeId = -1
  for (const item of cart) {
    switch (item.type) {
      case 'change_status':
        if (item.entry1 && item.newType1 && map.has(item.entry1.id))
          map.get(item.entry1.id)!.playerType = item.newType1
        if (item.entry2 && item.newType2 && map.has(item.entry2.id))
          map.get(item.entry2.id)!.playerType = item.newType2
        break
      case 'ltir':
        if (item.ltirEntry && map.has(item.ltirEntry.id))
          map.get(item.ltirEntry.id)!.playerType = 'ltir'
        break
      case 'return_ltir':
        if (item.deactivateActifEntry && map.has(item.deactivateActifEntry.id))
          map.get(item.deactivateActifEntry.id)!.playerType = item.deactivateNewType ?? 'reserviste'
        if (item.returnLtirEntry && map.has(item.returnLtirEntry.id))
          map.get(item.returnLtirEntry.id)!.playerType = item.returnNewType ?? 'actif'
        break
      case 'ltir_sign':
        if (item.ltirEntry && map.has(item.ltirEntry.id))
          map.get(item.ltirEntry.id)!.playerType = 'ltir'
        if (item.newPlayerEntry)
          map.set(fakeId--, { ...item.newPlayerEntry, id: fakeId, playerType: item.newPlayerType === 'reserviste' ? 'reserviste' : 'actif' })
        break
      case 'sign':
      case 'ballotage':
        if (item.newPlayerEntry)
          map.set(fakeId--, { ...item.newPlayerEntry, id: fakeId, playerType: item.newPlayerType ?? 'reserviste' })
        break
      case 'release':
        if (item.releaseEntry) map.delete(item.releaseEntry.id)
        break
    }
  }
  const all = [...map.values()]
  return {
    actifs:      all.filter(e => e.playerType === 'actif'),
    reservistes: all.filter(e => e.playerType === 'reserviste'),
    ltir:        all.filter(e => e.playerType === 'ltir'),
    recrues:     all.filter(e => e.playerType === 'recrue'),
  }
}

function computeCap(roster: RosterForPooler) {
  return [...roster.actifs, ...roster.reservistes].reduce((s, e) => s + (Number(e.capNumber) || 0), 0)
}

function cartItemToInput(item: CartItem): BatchActionInput {
  return {
    type: item.type,
    entry1Id:          item.entry1?.id,
    newType1:          item.newType1,
    entry2Id:          item.entry2?.id,
    newType2:          item.newType2,
    deactivateActifId: item.deactivateActifEntry?.id,
    deactivateNewType: item.deactivateNewType,
    returnNewType:     item.returnNewType,
    ltirEntryId:       item.ltirEntry?.id,
    returnLtirEntryId: item.returnLtirEntry?.id,
    releaseEntryId:    item.releaseEntry?.id,
    newPlayerId:       item.newPlayerId,
    newPlayerType:     item.newPlayerType,
    waiverClaimId:     item.waiverClaimId,
  }
}

// Computes how many AL / LTIR budget slots the current cart will consume
function cartSigningUsage(cart: CartItem[], dbLtir: number, maxLtir: number) {
  let alFromCart = 0
  let ltirFromCart = 0
  let ltirBudgetRemaining = Math.max(0, maxLtir - dbLtir)

  for (const item of cart) {
    if (item.type === 'sign') {
      alFromCart++
    } else if (item.type === 'ltir_sign') {
      if (ltirBudgetRemaining > 0) {
        ltirFromCart++
        ltirBudgetRemaining--
      } else {
        alFromCart++  // débord sur le budget AL
      }
    }
  }
  return { alFromCart, ltirFromCart }
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function EntrySelect({
  label, entries, value, onChange,
}: {
  label: string; entries: RosterEntry[]; value: number; onChange: (v: number) => void
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <select
        value={value || ''}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
      >
        <option value="">— Choisir —</option>
        {entries.filter(e => e.id > 0).map(e => (
          <option key={e.id} value={e.id}>{entryLabel(e)}</option>
        ))}
      </select>
    </div>
  )
}

function PlayerSearch({
  label, season, saisonId, onSelect,
}: {
  label: string; season: string; saisonId: number; onSelect: (p: PlayerSearchResult) => void
}) {
  const [query, setQuery]       = useState('')
  const [results, setResults]   = useState<PlayerSearchResult[]>([])
  const [selected, setSelected] = useState<PlayerSearchResult | null>(null)
  const [loading, setLoading]   = useState(false)
  const searchSeq = useRef(0)

  useEffect(() => {
    // Chaque recherche porte un numéro : une réponse plus ancienne qui arrive après une plus
    // récente est ignorée — sinon, en tapant vite, les résultats clignotaient et changeaient
    // tout seuls (David, 2026-10-02 ; même correctif que WatchlistPanel).
    const seq = ++searchSeq.current
    if (query.length < 2) { setResults([]); return }
    const t = setTimeout(async () => {
      setLoading(true)
      const found = await searchPlayersAction(query, season, saisonId).catch(() => null)
      if (seq !== searchSeq.current) return
      setLoading(false)
      if (found) setResults(found)
    }, 300)
    return () => clearTimeout(t)
  }, [query, season, saisonId])

  if (selected) {
    return (
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
        <div className="flex items-center gap-2 border border-green-300 bg-green-50 rounded px-3 py-2 text-sm">
          <span className="flex-1 font-medium text-gray-800">
            {selected.lastName}, {selected.firstName}
            {selected.ahlTeamName && <span className="ml-2 text-[10px] font-bold bg-violet-100 text-violet-700 rounded px-1 py-0.5">AHL</span>}
          </span>
          {selected.capNumber != null && <span className="text-xs text-gray-500">{capFmt(selected.capNumber)}</span>}
          <button onClick={() => { setSelected(null); setQuery('') }} className="text-gray-400 hover:text-gray-600 text-xs">✕</button>
        </div>
      </div>
    )
  }

  return (
    <div className="relative">
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        type="text" value={query} onChange={e => setQuery(e.target.value)}
        placeholder="Rechercher par nom..."
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
      />
      {loading && <p className="text-xs text-gray-400 mt-1">Recherche...</p>}
      {results.length > 0 && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded shadow-lg max-h-48 overflow-y-auto">
          {results.map(p => (
            <button key={p.id}
              onClick={() => { setSelected(p); setResults([]); setQuery(''); onSelect(p) }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 flex items-center gap-2"
            >
              <span className="font-medium">{p.lastName}, {p.firstName}</span>
              {p.position && <span className="text-xs text-gray-400">{p.position}</span>}
              {p.ahlTeamName && <span className="text-[10px] font-bold bg-violet-100 text-violet-700 rounded px-1 py-0.5" title={`Dans la Ligue américaine : ${p.ahlTeamName}`}>AHL</span>}
              {p.benchGames != null && <BenchBadge games={p.benchGames} />}
              <span className="ml-auto flex items-center gap-2 shrink-0">
                {p.capNumber != null && <span className="text-xs text-gray-500">{capFmt(p.capNumber)}</span>}
                {p.teamCode && <span className="text-xs text-gray-500">{p.teamCode}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function fmtReturnDay(day: string | null): string {
  if (!day) return ''
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', timeZone: 'UTC' })
}

// ─── Action definitions ───────────────────────────────────────────────────────

const ACTION_DEFS: { type: ActionType; label: string; description: string; adminOnly?: boolean }[] = [
  { type: 'change_status',   label: 'Changement de statut', description: 'Actif / Réserviste / Recrue' },
  { type: 'sign',            label: 'Signature',         description: 'Ajouter un agent libre' },
  { type: 'ballotage',      label: 'Ballotage',         description: 'Réclamer un joueur au ballotage', adminOnly: true },
  { type: 'release',         label: 'Libération',        description: 'Retirer un joueur' },
  // LTIR/LTIR+Signature ouverts aux poolers le 2026-09-23 (David) — passait auparavant
  // seulement par l'admin puisqu'il n'y avait aucune vérification possible ; maintenant que la
  // soumission passe par une demande d'approbation (voir handleSubmit, bandeau "En attente
  // d'approbation"), le pooler peut l'initier lui-même. Retour LTIR ouvert aux poolers le
  // 2026-10-05 (David) : un joueur qui recommence à jouer doit être réintégré par son pooler
  // dans un délai (voir lib/ltirReturns.ts) — effet immédiat, soumis à validateRosterLimits.
  { type: 'ltir',            label: 'LTIR',              description: 'Actif ou réserviste → LTIR' },
  { type: 'return_ltir',     label: 'Retour LTIR',       description: 'LTIR → actif ou réserviste' },
  { type: 'ltir_sign',       label: 'LTIR + signature',  description: 'LTIR et signer' },
]

// ─── Main component ───────────────────────────────────────────────────────────

export default function GestionEffectifsManager({
  isAdmin,
  initialTab,
  tradesOnly = false,
  tradePrefill,
  poolers,
  selfPoolerId,
  selfPoolerName,
  saisonId,
  season,
  poolCap,
  delaiReactivationJours,
  dureeMinLtirJours = 0,
  maxSignaturesAl,
  maxSignaturesLtir,
}: {
  isAdmin: boolean
  // Onglet initial (lien "Voir sur Cap Crunch" depuis un courriel/push de ballotage,
  // `/gestion-effectifs?tab=ballotage` — David, 2026-09-21). Optionnel, défaut 'mouvements'.
  initialTab?: 'mouvements' | 'ballotage' | 'echanges'
  tradesOnly?: boolean  // pré-saison : seul l'onglet Échanges (David, 2026-10-03)
  tradePrefill?: TradePrefill  // « Faire une offre » depuis le marché des échanges
  poolers?: { id: string; name: string }[]
  selfPoolerId?: string
  selfPoolerName?: string
  saisonId: number
  season: string
  poolCap: number
  delaiReactivationJours: number
  /** Durée minimale sur LTIR (jours civils) — voir submitBatchAction. */
  dureeMinLtirJours?: number
  maxSignaturesAl: number
  maxSignaturesLtir: number
}) {
  const [activeTab, setActiveTab] = useState<'mouvements' | 'ballotage' | 'echanges'>(initialTab ?? 'mouvements')

  const [poolerId, setPoolerId]           = useState(selfPoolerId ?? '')
  const [roster, setRoster]               = useState<RosterForPooler | null>(null)
  const [loadingRoster, setLoadingRoster] = useState(false)
  const [dbCounts, setDbCounts]           = useState<SigningCounts>({ al: 0, ltir: 0 })
  // Claims de ballotage gagnés en attente (David, 2026-09-21) — voir bandeau plus bas.
  const [awardedClaims, setAwardedClaims] = useState<AwardedClaim[]>([])
  // Demandes de LTIR en attente d'approbation admin (David, 2026-09-23) — voir bandeau plus bas.
  const [pendingLtirRequests, setPendingLtirRequests] = useState<LtirRequestView[]>([])
  // Joueurs sur LTIR qui ont recommencé à jouer (David, 2026-10-05) — voir bandeau plus bas.
  const [ltirReturns, setLtirReturns] = useState<LtirReturnWatchView[]>([])

  // Cart
  const [cart, setCart] = useState<CartItem[]>([])

  // Add-form fields
  const [addType, setAddType]               = useState<ActionType | null>(null)
  const [addEntry1Id, setAddEntry1Id]       = useState(0)
  const [addNewType1, setAddNewType1]       = useState<RosterStatus | ''>('')
  const [addEntry2Id, setAddEntry2Id]       = useState(0)
  const [addNewType2, setAddNewType2]       = useState<RosterStatus | ''>('')
  const [addDeactifId, setAddDeactifId]     = useState(0)
  const [addDeactifNewType, setAddDeactifNewType] = useState<'reserviste' | 'ltir' | 'recrue'>('reserviste')
  const [addReturnNewType, setAddReturnNewType] = useState<'actif' | 'reserviste'>('actif')
  const [addLtirId, setAddLtirId]           = useState(0)
  const [addReturnLtirId, setAddReturnLtirId] = useState(0)
  const [addReleaseId, setAddReleaseId]     = useState(0)
  const [addNewPlayer, setAddNewPlayer]     = useState<PlayerSearchResult | null>(null)
  const [addNewPlayerType, setAddNewPlayerType] = useState<'actif' | 'reserviste' | 'recrue'>('actif')
  // LTIR + signature (David, 2026-10-11) : statut de l'agent libre au choix ; null = même statut
  // que le joueur mis sur LTIR (valeur proposée par défaut).
  const [addLtirReplType, setAddLtirReplType] = useState<'actif' | 'reserviste' | null>(null)
  const [searchKey, setSearchKey]           = useState(0)

  // Changements programmés (David, 2026-12-11) : panier appliqué à une date à venir.
  const [scheduleMode, setScheduleMode]         = useState(false)
  const [scheduleDate, setScheduleDate]         = useState('')
  const [scheduleWindow, setScheduleWindow]     = useState<ScheduleWindow | null>(null)
  const [scheduledMoves, setScheduledMoves]     = useState<ScheduledMoveView[]>([])
  const [scheduleSuccess, setScheduleSuccess]   = useState<string | null>(null)
  // Lot programmé en cours de modification (David, 2026-12-27) : son contenu est dans le panier.
  const [editingMove, setEditingMove]           = useState<ScheduledMoveView | null>(null)
  const scheduleAsOf = scheduleMode && scheduleDate ? new Date(`${scheduleDate}T12:00:00Z`) : undefined

  // Admin date override
  const [forceDateEnabled, setForceDateEnabled] = useState(false)
  const [forcedDate, setForcedDate]             = useState(todayLocal)
  // Heure facultative (David, 2026-12-19) : vide = 8 h, ou juste après un autre mouvement du jour.
  const [forcedTime, setForcedTime]             = useState('')
  // Joueurs du panier dont le match de la date forcée est déjà commencé (changement rétroactif).
  const [startedTeams, setStartedTeams]         = useState<string[]>([])
  const cartPlayers = useMemo(() => {
    const seen = new Map<number, RosterEntry>()
    for (const item of cart) {
      for (const e of [item.entry1, item.entry2, item.ltirEntry, item.returnLtirEntry, item.deactivateActifEntry, item.releaseEntry, item.newPlayerEntry]) {
        if (e?.teamCode) seen.set(e.playerId, e)
      }
    }
    return Array.from(seen.values())
  }, [cart])
  const cartTeamsKey = useMemo(() => Array.from(new Set(cartPlayers.map(e => e.teamCode as string))).sort().join(','), [cartPlayers])
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const teams = isAdmin && forceDateEnabled && cartTeamsKey
        ? await getStartedTeamsOnDateAction(forcedDate, cartTeamsKey.split(','), forcedTime || undefined)
        : []
      if (!cancelled) setStartedTeams(teams)
    }
    void load()
    return () => { cancelled = true }
  }, [isAdmin, forceDateEnabled, forcedDate, forcedTime, cartTeamsKey])
  const retroactivePlayers = cartPlayers.filter(e => startedTeams.includes(e.teamCode as string))

  // Submit
  const [isPending, startTransition] = useTransition()
  const [error, setError]   = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [successIsRequest, setSuccessIsRequest] = useState(false)
  const [successLtirDirect, setSuccessLtirDirect] = useState(false)
  const [submitWarning, setSubmitWarning] = useState<string | null>(null)
  const [historyRefresh, setHistoryRefresh] = useState(0)

  // Choses à faire du pooler (pastilles des onglets — David, 2026-10-03). Seulement sur sa propre
  // page : dans le hub admin, le pooler affiché n'est pas forcément l'utilisateur connecté.
  const todo = usePoolerTodo(!!selfPoolerId)
  // Ouvrir l'onglet Ballotage marque les joueurs déjà au ballotage comme vus.
  useEffect(() => {
    if (activeTab === 'ballotage' && selfPoolerId) markBallotageSeen()
  }, [activeTab, selfPoolerId])

  // Proposition d'échange en préparation (onglet Échanges), pour l'aperçu de l'alignement.
  const [tradeDraft, setTradeDraft] = useState<TradeDraft | null>(null)

  // ── Derived ────────────────────────────────────────────────────────────────

  const projected = useMemo(
    () => roster ? projectRoster(roster, cart) : null,
    [roster, cart],
  )

  const cartClaimIds = useMemo(
    () => new Set(cart.filter(c => c.waiverClaimId != null).map(c => c.waiverClaimId)),
    [cart],
  )

  const capUsed  = useMemo(() => projected ? computeCap(projected) : 0, [projected])
  const capOver  = capUsed > poolCap
  const estimatedCapEntries = useMemo(
    () => projected ? [...projected.actifs, ...projected.reservistes].filter(e => e.isEstimatedCap) : [],
    [projected],
  )

  const actifCounts = useMemo(() => {
    if (!projected) return { F: 0, D: 0, G: 0 }
    return projected.actifs.reduce((acc, e) => { acc[posCategory(e.position)]++; return acc }, { F: 0, D: 0, G: 0 })
  }, [projected])

  // Signing budget
  const { alFromCart, ltirFromCart } = useMemo(
    () => cartSigningUsage(cart, dbCounts.ltir, maxSignaturesLtir),
    [cart, dbCounts.ltir, maxSignaturesLtir],
  )
  const totalAlUsed   = dbCounts.al + alFromCart
  const totalLtirUsed = dbCounts.ltir + ltirFromCart
  const alRemaining   = maxSignaturesAl - totalAlUsed
  const ltirRemaining = maxSignaturesLtir - totalLtirUsed

  // Can we add one more sign / ltir_sign?
  const canAddSign = alRemaining > 0
  const canAddLtirSign = ltirRemaining > 0 || alRemaining > 0

  // Reactivation lock for currently selected entries (non-admins)
  // — moins les exceptions (poste vacant, actif blessé désactivé dans le même lot).
  const formMoves: StatusMove[] = []
  if (addType === 'change_status') {
    const e1 = findEntry(addEntry1Id)
    const e2 = findEntry(addEntry2Id)
    if (e1 && addNewType1) formMoves.push({ entry: e1, to: addNewType1 })
    if (e2 && addNewType2) formMoves.push({ entry: e2, to: addNewType2 })
  } else if (addType === 'return_ltir') {
    const ret = findEntry(addReturnLtirId)
    const act = addReturnNewType === 'actif' ? findEntry(addDeactifId) : undefined
    if (ret) formMoves.push({ entry: ret, to: addReturnNewType })
    if (act) formMoves.push({ entry: act, to: addDeactifNewType })
  }
  const blockedIds = blockedReactivations(roster, [...cartMoves(cart), ...formMoves], delaiReactivationJours, cart.filter(i => i.type === 'ballotage').length, scheduleAsOf)
  const returnLtirLocked  = !isAdmin && blockedIds.has(addReturnLtirId)
  // Durée minimale sur LTIR (David, 2026-11-08) : levée seulement si le panier met sur LTIR un
  // joueur de même position admissible au LTIR. Même règle que submitBatchAction (source de vérité).
  const returnLtirEntry = addType === 'return_ltir' ? findEntry(addReturnLtirId) : undefined
  const ltirMinUntil = returnLtirEntry?.ltirSince && dureeMinLtirJours > 0
    && isReactivationLocked(returnLtirEntry.ltirSince, dureeMinLtirJours)
    ? formatUnlockDay(returnLtirEntry.ltirSince, dureeMinLtirJours) : null
  const ltirSwapInCart = !!returnLtirEntry && cart.some(item =>
    (item.type === 'ltir' || item.type === 'ltir_sign') && !!item.ltirEntry
    && posCategory(item.ltirEntry.position) === posCategory(returnLtirEntry.position)
    && !!item.ltirEntry.injury?.eligible && !item.ltirEntry.injury.backInAction)
    // Exception élargie (David, 2026-11-25) : un actif de même position blessé (pas en AHL),
    // envoyé en réserve ou en banque dans ce même lot — le panier ou le formulaire en cours.
    || (!!returnLtirEntry && [...cartMoves(cart), ...formMoves].some(m =>
      m.entry.id !== returnLtirEntry.id && m.entry.playerType === 'actif'
      && (m.to === 'reserviste' || m.to === 'recrue') && !m.entry.ahlTeamName
      && !!m.entry.injury && !m.entry.injury.backInAction
      && posCategory(m.entry.position) === posCategory(returnLtirEntry.position)))
  // L'admin n'est jamais bloqué, mais le contournement est noté publiquement (override_note).
  const ltirMinBlocked = !isAdmin && !!ltirMinUntil && !ltirSwapInCart
  const entry1Locked = !isAdmin && addNewType1 === 'actif' && blockedIds.has(addEntry1Id)
  const entry2Locked = !isAdmin && addNewType2 === 'actif' && blockedIds.has(addEntry2Id)

  const compositionOk = actifCounts.F === 12 && actifCounts.D === 6 && actifCounts.G === 2
  const reservistesOk = (projected?.reservistes.length ?? 0) >= 2
  const canSubmit     = cart.length > 0 && !capOver && compositionOk && reservistesOk && !isPending
  // Programmable : seulement des changements de statut (actif, réserviste, banque de recrues).
  const cartSchedulable = cart.length > 0 && cart.every(i => i.type === 'change_status')
  const canSchedule   = canSubmit && cartSchedulable && !!scheduleDate

  // ── Effects ────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!poolerId) { setRoster(null); return }
    setLoadingRoster(true)
    setCart([])
    setEditingMove(null)
    resetAddForm()
    setSuccess(false)
    setError(null)
    Promise.all([
      getPoolerRosterAction(poolerId, saisonId, season),
      getSigningCountsAction(poolerId, saisonId),
    ]).then(([r, counts]) => {
      setRoster(r)
      setDbCounts(counts)
      setLoadingRoster(false)
    })
  }, [poolerId, saisonId, season])

  // Claims gagnés — effet séparé, redéclenché aussi en revenant sur l'onglet Mouvements
  // (David, 2026-09-21) : la résolution d'un claim (open → awarded) se déclenche seulement en
  // ouvrant l'onglet Ballotage (BallotageTab appelle getWaiverClaimsAction, qui résout les
  // claims expirés) — sans ce second déclencheur, un pooler qui avait déjà chargé Mouvements
  // avant cette résolution ne voyait jamais le bandeau tant qu'il ne rechargeait pas la page.
  useEffect(() => {
    if (!poolerId || activeTab !== 'mouvements') return
    getAwardedWaiverClaimsAction(saisonId, poolerId, season).then(setAwardedClaims)
  }, [poolerId, saisonId, season, activeTab])

  // Changements programmés du pooler et fenêtre de dates permise (David, 2026-12-11).
  useEffect(() => {
    if (!poolerId || activeTab !== 'mouvements') return
    listScheduledMovesAction(poolerId, saisonId).then(setScheduledMoves).catch(() => setScheduledMoves([]))
    getScheduleWindowAction().then(w => {
      setScheduleWindow(w)
      setScheduleDate(d => d || w.minDate)
    }).catch(() => {})
  }, [poolerId, saisonId, activeTab])

  // Annulation depuis le panneau « À faire » (David, 2026-12-27) : relire la liste.
  useEffect(() => {
    if (!poolerId) return
    return onScheduledMovesChanged(() => {
      listScheduledMovesAction(poolerId, saisonId).then(moves => {
        setScheduledMoves(moves)
        setEditingMove(m => m && moves.some(x => x.id === m.id && x.status === 'pending') ? m : null)
      }).catch(() => {})
    })
  }, [poolerId, saisonId])

  // Demandes de LTIR en attente (David, 2026-09-23) — même second déclencheur que les claims
  // de ballotage ci-dessus (l'admin peut approuver/rejeter pendant qu'on est déjà sur l'onglet).
  useEffect(() => {
    if (!poolerId || activeTab !== 'mouvements') return
    getPendingLtirRequestsAction(saisonId, poolerId).then(setPendingLtirRequests)
    getLtirReturnWatchesAction(saisonId, poolerId).then(setLtirReturns)
  }, [poolerId, saisonId, activeTab])

  function resetAddForm() {
    setAddType(null)
    setAddEntry1Id(0); setAddNewType1(''); setAddEntry2Id(0); setAddNewType2('')
    setAddDeactifId(0); setAddDeactifNewType('reserviste')
    setAddLtirId(0); setAddReturnLtirId(0); setAddReturnNewType('actif')
    setAddReleaseId(0); setAddNewPlayer(null)
    setAddNewPlayerType('actif')
    setAddLtirReplType(null)
    setSearchKey(k => k + 1)
  }

  function handleSelectAddType(type: ActionType) {
    setAddType(type)
    setAddEntry1Id(0); setAddNewType1(''); setAddEntry2Id(0); setAddNewType2('')
    setAddDeactifId(0); setAddDeactifNewType('reserviste')
    setAddLtirId(0); setAddReturnLtirId(0); setAddReturnNewType('actif')
    setAddReleaseId(0); setAddNewPlayer(null)
    setAddNewPlayerType('actif')
    setAddLtirReplType(null)
    setSearchKey(k => k + 1)
  }

  function findEntry(id: number): RosterEntry | undefined {
    if (!projected) return undefined
    return [...projected.actifs, ...projected.reservistes, ...projected.ltir, ...projected.recrues].find(e => e.id === id)
  }

  function isAddReady(): boolean {
    if (!addType) return false
    switch (addType) {
      case 'change_status':
        return !!(
          addEntry1Id && addNewType1 && !entry1Locked &&
          (!addEntry2Id || (addNewType2 && !entry2Locked && addEntry2Id !== addEntry1Id))
        )
      case 'ltir':
        return !!addLtirId
      case 'return_ltir':
        return !!(addReturnLtirId && !(addReturnNewType === 'actif' && returnLtirLocked) && !ltirMinBlocked)
      case 'ltir_sign':
        return !!(addLtirId && addNewPlayer && canAddLtirSign)
      case 'sign':
        return !!(addNewPlayer && canAddSign)
      case 'ballotage':
        return !!addNewPlayer
      case 'release':
        return !!addReleaseId
      default:
        return false
    }
  }

  function buildCartItem(): CartItem | null {
    if (!addType || !projected) return null
    const localId = crypto.randomUUID()

    const makeNewEntry = (type: 'actif' | 'reserviste' | 'recrue'): RosterEntry => ({
      id: -(Date.now()),
      playerId: addNewPlayer!.id,
      playerType: type,
      firstName: addNewPlayer!.firstName,
      lastName: addNewPlayer!.lastName,
      position: addNewPlayer!.position,
      teamCode: addNewPlayer!.teamCode,
      nhlId: addNewPlayer!.nhlId,
      capNumber: addNewPlayer!.capNumber,
      isEstimatedCap: false,
      lastDeactivatedAt: null,
      recrueEligible: false,
      injury: null,
    })

    switch (addType) {
      case 'change_status': {
        const e1 = findEntry(addEntry1Id)
        if (!e1 || !addNewType1) return null
        const item: CartItem = {
          localId, type: 'change_status',
          label: `Statut : ${e1.lastName}, ${e1.firstName} → ${STATUS_SHORT[addNewType1]}`,
          entry1: e1, newType1: addNewType1,
        }
        if (addEntry2Id && addNewType2) {
          const e2 = findEntry(addEntry2Id)
          if (e2) {
            item.entry2 = e2
            item.newType2 = addNewType2
            item.label = `Statut : ${e1.lastName} → ${STATUS_SHORT[addNewType1]} / ${e2.lastName} → ${STATUS_SHORT[addNewType2]}`
          }
        }
        return item
      }
      case 'ltir': {
        const e = findEntry(addLtirId)
        if (!e) return null
        return { localId, type: 'ltir', label: `LTIR : ${e.lastName}, ${e.firstName}`, ltirEntry: e }
      }
      case 'return_ltir': {
        const ret = findEntry(addReturnLtirId)
        // L'actif à désactiver en échange est facultatif, et seulement pour un retour comme actif.
        const act = addReturnNewType === 'actif' ? findEntry(addDeactifId) : undefined
        if (!ret) return null
        return {
          localId, type: 'return_ltir',
          label: `Retour LTIR : ${ret.lastName} → ${addReturnNewType === 'actif' ? 'ACT' : 'RÉS'}${act ? ` / ${act.lastName} → ${addDeactifNewType === 'ltir' ? 'LTIR' : addDeactifNewType === 'recrue' ? 'REC' : 'RÉS'}` : ''}`,
          returnLtirEntry: ret, returnNewType: addReturnNewType,
          deactivateActifEntry: act, deactivateNewType: act ? addDeactifNewType : undefined,
        }
      }
      case 'ltir_sign': {
        const e = findEntry(addLtirId)
        if (!e || !addNewPlayer) return null
        // Statut choisi pour le remplaçant ; par défaut, celui du joueur mis sur LTIR.
        const replType = addLtirReplType ?? (e.playerType === 'reserviste' ? 'reserviste' : 'actif')
        return { localId, type: 'ltir_sign', label: `LTIR+Sign : ${e.lastName} → LTIR / ${addNewPlayer.lastName} → ${replType === 'actif' ? 'ACT' : 'RÉS'}`, ltirEntry: e, newPlayerEntry: makeNewEntry(replType), newPlayerId: addNewPlayer.id, newPlayerType: replType }
      }
      case 'sign': {
        if (!addNewPlayer) return null
        return { localId, type: 'sign', label: `Signature : ${addNewPlayer.lastName}, ${addNewPlayer.firstName} (${STATUS_LABEL[addNewPlayerType]})`, newPlayerEntry: makeNewEntry(addNewPlayerType), newPlayerId: addNewPlayer.id, newPlayerType: addNewPlayerType }
      }
      case 'ballotage': {
        if (!addNewPlayer) return null
        return { localId, type: 'ballotage', label: `Ballotage : ${addNewPlayer.lastName}, ${addNewPlayer.firstName} (${STATUS_LABEL[addNewPlayerType]})`, newPlayerEntry: makeNewEntry(addNewPlayerType), newPlayerId: addNewPlayer.id, newPlayerType: addNewPlayerType }
      }
      case 'release': {
        const e = findEntry(addReleaseId)
        if (!e) return null
        return { localId, type: 'release', label: `Libération : ${e.lastName}, ${e.firstName}`, releaseEntry: e }
      }
      default: return null
    }
  }

  function handleAddToCart() {
    const item = buildCartItem()
    if (!item) return
    setCart(c => [...c, item])
    resetAddForm()
    setError(null); setSuccess(false)
  }

  // Ajoute directement un claim de ballotage gagné au panier — pas de recherche manuelle, le
  // joueur et le waiverClaimId viennent du claim lui-même (David, 2026-09-21). Voir le bandeau
  // "Ballotage" plus bas.
  function handleAddAwardedClaim(claim: AwardedClaim, playerType: 'actif' | 'reserviste') {
    const [lastName, firstName] = claim.playerName.split(', ')
    const newPlayerEntry: RosterEntry = {
      id: -claim.id,
      playerId: claim.playerId,
      playerType,
      firstName: firstName ?? '',
      lastName: lastName ?? claim.playerName,
      position: claim.position,
      teamCode: claim.teamCode,
      nhlId: null,
      capNumber: claim.capNumber,
      isEstimatedCap: false,
      lastDeactivatedAt: null,
      recrueEligible: false,
      injury: null,
    }
    setCart(c => [...c, {
      localId: crypto.randomUUID(), type: 'ballotage',
      label: `Ballotage : ${claim.playerName} (${STATUS_LABEL[playerType]})`,
      newPlayerEntry, newPlayerId: claim.playerId, newPlayerType: playerType,
      waiverClaimId: claim.id,
    }])
    setError(null); setSuccess(false)
  }

  function handleSubmit() {
    setError(null)
    setSubmitWarning(null)
    startTransition(async () => {
      // Mise sur LTIR en libre-service (David, 2026-09-23) : passe maintenant par une demande
      // d'approbation admin plutôt qu'un effet immédiat — voir bandeau "En attente d'approbation"
      // plus bas. L'admin, lui, garde l'effet immédiat habituel (jamais bloqué, comme partout
      // ailleurs dans l'app).
      // Depuis le 2026-10-11 (David) : avec un LTIR dans le panier, TOUT le panier attend
      // l'approbation et s'applique d'un coup, validé sur l'état final — le reste du panier
      // dépend souvent du LTIR (ex. : activer un réserviste pour combler le poste).
      // Depuis le 2026-12-20 (David) : joueur admissible au LTIR (badge vert) → effet immédiat, sans
      // approbation ; l'admin est avisé et corrige au besoin. Seul un joueur pas admissible passe
      // encore par une demande. Le serveur revérifie l'admissibilité (lib/rosterBatch.ts).
      const ltirItems = !isAdmin ? cart.filter(c => c.type === 'ltir' || c.type === 'ltir_sign') : []
      const needsApproval = ltirItems.some(c => !isLtirDirect(c))
      if (needsApproval && ltirItems.length > 1) { setError('Une seule mise sur LTIR par demande : soumets-les séparément.'); return }
      const ltirItem = needsApproval ? ltirItems[0] : undefined
      const ltirDirect = !needsApproval && ltirItems.length > 0
      const otherItems = cart.filter(c => c !== ltirItem)

      if (ltirItem?.ltirEntry) {
        const result = await submitLtirRequestAction(
          saisonId, poolerId, ltirItem.ltirEntry.playerId, ltirItem.newPlayerId,
          ltirItem.type === 'ltir_sign' ? ltirItem.newPlayerType as 'actif' | 'reserviste' | undefined : undefined,
          otherItems.map(c => ({ label: c.label, action: cartItemToInput(c) })),
        )
        if (result.error) { setError(result.error); return }
        setSubmitWarning(result.deferred
          ? "Un match d'un joueur touché par ta demande est déjà commencé : si elle est approuvée, elle prendra effet demain."
          : null)
      } else if (otherItems.length > 0) {
        const result = await submitBatchAction({
          poolerId, saisonId,
          actions: otherItems.map(cartItemToInput),
          forcedDate: isAdmin && forceDateEnabled ? forcedDate : undefined,
          forcedTime: isAdmin && forceDateEnabled && forcedTime ? forcedTime : undefined,
        })
        if (result.error) { setError(result.error); return }
        setSubmitWarning(result.warning ?? null)
      }

      setSuccessIsRequest(!!ltirItem)
      setSuccessLtirDirect(ltirDirect)
      setSuccess(true)
      refreshPoolerTodo()  // ballotage complété, joueur revenu de LTIR, demande de LTIR soumise…
      setCart([])
      resetAddForm()
      setHistoryRefresh(k => k + 1)
      const [r, counts, claims, pendingLtir, returns] = await Promise.all([
        getPoolerRosterAction(poolerId, saisonId, season),
        getSigningCountsAction(poolerId, saisonId),
        getAwardedWaiverClaimsAction(saisonId, poolerId, season),
        getPendingLtirRequestsAction(saisonId, poolerId),
        getLtirReturnWatchesAction(saisonId, poolerId),
      ])
      setRoster(r)
      setDbCounts(counts)
      setAwardedClaims(claims)
      setPendingLtirRequests(pendingLtir)
      setLtirReturns(returns)
      // Un mouvement immédiat peut annuler un changement programmé (conflit).
      listScheduledMovesAction(poolerId, saisonId).then(setScheduledMoves).catch(() => {})
    })
  }

  function handleSchedule() {
    setError(null)
    setSubmitWarning(null)
    setSuccess(false)
    setScheduleSuccess(null)
    startTransition(async () => {
      const result = await scheduleMovesAction({
        poolerId, saisonId, effectiveDate: scheduleDate, actions: cart.map(cartItemToInput),
        replaceId: editingMove?.id,
      })
      if (result.error) { setError(result.error); return }
      setScheduleSuccess(result.success ?? 'Changement programmé.')
      setEditingMove(null)
      setCart([])
      resetAddForm()
      setScheduledMoves(await listScheduledMovesAction(poolerId, saisonId))
      refreshPoolerTodo()
    })
  }

  function handleCancelScheduled(move: ScheduledMoveView) {
    if (!confirm(`Annuler le changement programmé du ${fmtScheduledDay(move.effectiveDate)} ?`)) return
    setError(null)
    setScheduleSuccess(null)
    startTransition(async () => {
      const result = await cancelScheduledMoveAction(move.id)
      if (result.error) { setError(result.error); return }
      if (editingMove?.id === move.id) { setEditingMove(null); setCart([]) }
      setScheduledMoves(await listScheduledMovesAction(poolerId, saisonId))
      refreshPoolerTodo()
    })
  }
  // Modifier un lot programmé (David, 2026-12-27) : ses changements reviennent dans le panier, à
  // la même date ; « Enregistrer la modification » met le lot à jour en place.
  function handleEditScheduled(move: ScheduledMoveView) {
    if (!roster) return
    if (cart.length > 0 && !confirm('Ton panier actuel sera remplacé par ce changement programmé. Continuer ?')) return
    const base = [...roster.actifs, ...roster.reservistes, ...roster.ltir, ...roster.recrues]
    const items: CartItem[] = []
    for (const it of move.items) {
      const e = base.find(x => x.id === it.entryId)
      if (!e) { setError(`${it.playerName} n'est plus dans ton alignement : annule plutôt ce changement.`); return }
      items.push({
        localId: `sched-${move.id}-${it.entryId}`, type: 'change_status',
        label: `Statut : ${e.lastName}, ${e.firstName} → ${STATUS_SHORT[it.newType]}`,
        entry1: e, newType1: it.newType,
      })
    }
    setError(null)
    setSuccess(false)
    setScheduleSuccess(null)
    resetAddForm()
    setCart(items)
    setScheduleMode(true)
    setForceDateEnabled(false)
    setScheduleDate(move.effectiveDate)
    setEditingMove(move)
  }

  function handleAbandonEdit() {
    setEditingMove(null)
    setCart([])
    resetAddForm()
  }


  // Pré-remplit le formulaire « Retour LTIR » avec le joueur du bandeau (David, 2026-10-05).
  function handlePrepareLtirReturn(playerId: number) {
    const entry = projected?.ltir.find(e => e.playerId === playerId)
    if (!entry) return
    handleSelectAddType('return_ltir')
    setAddReturnLtirId(entry.id)
  }

  // Renoncer à un ballotage remporté (David, 2026-10-30) : le joueur passe au réclamant suivant.
  function handleRenounceAwardedClaim(claim: AwardedClaim) {
    if (!confirm(`Renoncer à ${claim.playerName} ? Le joueur ira au prochain pooler qui l'a réclamé (ou redeviendra agent libre). C'est définitif.`)) return
    startTransition(async () => {
      const result = await renounceAwardedWaiverClaimAction(saisonId, claim.id)
      if (result.error) { setError(result.error); return }
      setAwardedClaims(prev => prev.filter(c => c.id !== claim.id))
      refreshPoolerTodo()
    })
  }

  function handleCancelLtirRequest(requestId: number) {
    startTransition(async () => {
      const result = await cancelLtirRequestAction(requestId, poolerId)
      if (result.error) { setError(result.error); return }
      setPendingLtirRequests(prev => prev.filter(r => r.id !== requestId))
    })
  }

  // ── Add-form fields ────────────────────────────────────────────────────────

  function renderLockWarning(entry: RosterEntry | undefined, label: string) {
    if (!entry || !isLocked(entry, delaiReactivationJours, scheduleAsOf)) return null
    if (scheduleAsOf && !isAdmin) {
      return (
        <p className="text-xs text-orange-600 mt-1">
          {label} ne peut pas être réactivé avant le {unlockDate(entry, delaiReactivationJours)} (délai {delaiReactivationJours}{' '}j) : choisis une date de programmation à partir de ce jour-là.
        </p>
      )
    }
    if (!isAdmin && !blockedIds.has(entry.id)) {
      return (
        <p className="text-xs text-green-700 mt-1">
          Délai de réactivation levé pour ce mouvement : {label.toLowerCase()}{' '}remplace un joueur actif blessé, comble un poste vacant ou accompagne l&apos;ajout d&apos;un joueur réclamé au ballotage.
        </p>
      )
    }
    return (
      <p className="text-xs text-orange-600 mt-1">
        {label} ne peut pas être réactivé avant le {unlockDate(entry, delaiReactivationJours)} (délai {delaiReactivationJours}{' '}j), sauf pour remplacer un joueur actif blessé, ou avec l&apos;ajout d&apos;un joueur réclamé au ballotage, dans le même lot.
        {isAdmin && <> Tu es admin : rien ne te bloque, mais si tu passes outre, ce sera indiqué publiquement (historique du pooler et Journal des activités).</>}
      </p>
    )
  }

  function renderAddFields() {
    if (!addType || !projected) return null
    switch (addType) {
      case 'change_status': {
        const combined = [...projected.actifs, ...projected.reservistes, ...projected.recrues]
        const e1 = findEntry(addEntry1Id)
        const e2 = findEntry(addEntry2Id)
        const options1 = allowedNewStatuses(e1)
        const options2 = allowedNewStatuses(e2)
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <EntrySelect
                label="Joueur"
                entries={combined}
                value={addEntry1Id}
                onChange={v => { setAddEntry1Id(v); setAddNewType1('') }}
              />
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Nouveau statut</label>
                <select
                  value={addNewType1}
                  onChange={e => setAddNewType1(e.target.value as RosterStatus)}
                  disabled={!e1}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <option value="">— Choisir —</option>
                  {options1.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
                {isUnsignedRecrue(e1) ? (
                  <p className="text-xs text-amber-700 mt-1">Pas de contrat LNH pour cette saison : une recrue sans contrat reste dans la banque.</p>
                ) : e1 && e1.playerType !== 'recrue' && !e1.recrueEligible && (
                  <p className="text-xs text-gray-400 mt-1">Ce joueur n&apos;est plus protégé : retour à la banque impossible.</p>
                )}
              </div>
            </div>
            {renderLockWarning(addNewType1 === 'actif' ? e1 : undefined, 'Ce joueur')}

            <div className="pt-3 border-t border-gray-100 space-y-4">
              <p className="text-xs text-gray-500">2e joueur (optionnel — pour un échange en une seule action)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <EntrySelect
                  label="Joueur"
                  entries={combined.filter(e => e.id !== addEntry1Id)}
                  value={addEntry2Id}
                  onChange={v => { setAddEntry2Id(v); setAddNewType2('') }}
                />
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nouveau statut</label>
                  <select
                    value={addNewType2}
                    onChange={e => setAddNewType2(e.target.value as RosterStatus)}
                    disabled={!e2}
                    className="w-full border border-gray-300 rounded px-3 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-400"
                  >
                    <option value="">— Choisir —</option>
                    {options2.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                  </select>
                </div>
              </div>
              {renderLockWarning(addNewType2 === 'actif' ? e2 : undefined, 'Ce joueur')}
            </div>
          </div>
        )
      }
      case 'ltir':
        return <EntrySelect label="Joueur à mettre sur LTIR (actif ou réserviste)" entries={[...projected.actifs, ...projected.reservistes]} value={addLtirId} onChange={setAddLtirId} />
      case 'return_ltir':
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <EntrySelect label="Joueur LTIR à réintégrer" entries={projected.ltir} value={addReturnLtirId} onChange={setAddReturnLtirId} />
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Il revient comme</label>
                <select
                  value={addReturnNewType}
                  onChange={e => setAddReturnNewType(e.target.value as 'actif' | 'reserviste')}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
                >
                  <option value="actif">Actif</option>
                  <option value="reserviste">Réserviste</option>
                </select>
              </div>
            </div>
            {addReturnNewType === 'actif' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <EntrySelect
                  label="Actif à désactiver en échange (facultatif)"
                  entries={projected.actifs}
                  value={addDeactifId}
                  onChange={id => {
                    setAddDeactifId(id)
                    // « Banque de recrues » seulement pour un joueur encore protégé.
                    if (addDeactifNewType === 'recrue' && !findEntry(id)?.recrueEligible) setAddDeactifNewType('reserviste')
                  }}
                />
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Ce joueur devient</label>
                  <select
                    value={addDeactifNewType}
                    onChange={e => setAddDeactifNewType(e.target.value as 'reserviste' | 'ltir' | 'recrue')}
                    disabled={!addDeactifId}
                    className="w-full border border-gray-300 rounded px-3 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-400"
                  >
                    <option value="reserviste">Réserviste</option>
                    <option value="ltir">LTIR (coïncide avec une nouvelle blessure)</option>
                    {findEntry(addDeactifId)?.recrueEligible && <option value="recrue">Banque de recrues</option>}
                  </select>
                </div>
              </div>
            )}
            <p className="text-xs text-gray-500">Au besoin, ajoute d&apos;autres mouvements au même lot pour garder un alignement conforme.</p>
            {renderLockWarning(addReturnNewType === 'actif' ? findEntry(addReturnLtirId) : undefined, 'Ce joueur')}
            {ltirMinUntil && (ltirSwapInCart ? (
              <p className="text-xs text-green-700">
                Durée minimale sur la LTIR levée : ce lot met sur la LTIR un joueur de la même position admissible au LTIR,
                ou envoie en réserve ou en banque un actif blessé de la même position.
              </p>
            ) : isAdmin ? (
              <p className="text-xs text-red-700">
                Durée minimale sur la LTIR : ce joueur devrait y rester jusqu&apos;au {ltirMinUntil}. Tu es admin, donc rien ne te bloque,
                mais le contournement sera indiqué publiquement (historique du pooler et Journal des activités).
              </p>
            ) : (
              <p className="text-xs text-orange-600">
                Ce joueur doit rester sur la LTIR jusqu&apos;au {ltirMinUntil}{' '}(durée minimale de {dureeMinLtirJours}{' '}jours), même s&apos;il a rejoué.
                Exceptions : désactive en échange un actif blessé de la même position (pas en AHL) vers la réserve ou la banque de recrues,
                ou ajoute d&apos;abord au panier la mise sur la LTIR d&apos;un joueur de la même position admissible au LTIR.
              </p>
            ))}
          </div>
        )
      case 'ltir_sign':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <EntrySelect label="Joueur à mettre sur LTIR (actif ou réserviste)" entries={[...projected.actifs, ...projected.reservistes]} value={addLtirId} onChange={setAddLtirId} />
            <div className="space-y-4">
              <PlayerSearch key={searchKey} label="Agent libre à signer" season={season} saisonId={saisonId} onSelect={setAddNewPlayer} />
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Statut de l&apos;agent libre</label>
                <select
                  value={addLtirReplType ?? (findEntry(addLtirId)?.playerType === 'reserviste' ? 'reserviste' : 'actif')}
                  onChange={e => setAddLtirReplType(e.target.value as 'actif' | 'reserviste')}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
                >
                  <option value="actif">Actif</option>
                  <option value="reserviste">Réserviste</option>
                </select>
              </div>
            </div>
            <p className="text-xs text-gray-500 sm:col-span-2">Au besoin, ajoute d&apos;autres mouvements au même panier pour garder un alignement conforme.</p>
          </div>
        )
      case 'sign':
      case 'ballotage':
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <PlayerSearch key={searchKey} label={addType === 'ballotage' ? 'Joueur réclamé au ballotage' : 'Joueur à signer'} season={season} saisonId={saisonId} onSelect={setAddNewPlayer} />
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Rôle</label>
              <select value={addNewPlayerType} onChange={e => setAddNewPlayerType(e.target.value as 'actif' | 'reserviste' | 'recrue')}
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm">
                <option value="actif">Actif</option>
                <option value="reserviste">Réserviste</option>
                {addType === 'sign' && <option value="recrue">Recrue (agent libre sur ELC)</option>}
              </select>
            </div>
          </div>
        )
      case 'release':
        return (
          <EntrySelect
            label="Joueur à libérer"
            entries={[...projected.actifs, ...projected.reservistes, ...projected.ltir].filter(e => e.id > 0)}
            value={addReleaseId}
            onChange={setAddReleaseId}
          />
        )
    }
  }

  const visibleActions = ACTION_DEFS
    .filter(a => isAdmin || !a.adminOnly)
    .filter(a => !scheduleMode || a.type === 'change_status')
    .map(a => (!isAdmin && (a.type === 'ltir' || a.type === 'ltir_sign'))
      ? { ...a, description: `${a.description} (approbation si non admissible)` }
      : a)
  // La liste de poolers n'est fournie que par le hub admin (/admin/effectifs) — la page
  // personnelle (/gestion-effectifs) n'agit jamais que sur son propre pooler, même pour
  // un admin, donc le sélecteur ne doit dépendre de rien d'autre que de la présence de
  // cette liste (pas de isAdmin seul, sinon un admin sur sa propre page voit un menu
  // déroulant vide — repéré par David le 2026-08-13).
  const showPoolerPicker = !!poolers && poolers.length > 0
  const poolerName = poolers?.find(p => p.id === poolerId)?.name ?? selfPoolerName ?? ''

  // ── Signing budget pill helper ─────────────────────────────────────────────

  function BudgetPill({ used, max, label }: { used: number; max: number; label: string }) {
    const pct = max > 0 ? used / max : 0
    const color = pct >= 1 ? 'bg-red-100 text-red-700' : pct >= 0.75 ? 'bg-orange-100 text-orange-700' : 'bg-green-100 text-green-700'
    return (
      <span className={`inline-flex items-center gap-1 text-sm font-semibold px-2.5 py-0.5 rounded-full ${color}`}>
        {label} : {used}/{max}
      </span>
    )
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  const mainContent = (
    <div className="min-w-0 space-y-6">

      {/* Pooler selector — hub admin seulement (liste fournie par l'appelant) */}
      {showPoolerPicker && (
        <div className="bg-white rounded-lg shadow p-5">
          <label className="block text-sm font-medium text-gray-700 mb-1">Pooler</label>
          <select value={poolerId} onChange={e => setPoolerId(e.target.value)}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm">
            <option value="">— Choisir un pooler —</option>
            {poolers?.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}

      {loadingRoster && (
        <div className="bg-white rounded-lg shadow p-8 text-center text-gray-400 text-sm">Chargement du roster...</div>
      )}

      {/* Signing budget (visible once roster loaded) */}
      {roster && (
        <div className="bg-white rounded-lg shadow px-5 py-3 flex flex-wrap items-center gap-3">
          <span className="text-sm text-gray-800 font-semibold">Agents libres cette saison :</span>
          <BudgetPill used={totalAlUsed} max={maxSignaturesAl} label="Standard" />
          <BudgetPill used={totalLtirUsed} max={maxSignaturesLtir} label="LTIR" />
          {!isAdmin && (
            <span className="text-xs text-gray-400 ml-auto">Délai de réactivation : {delaiReactivationJours} j</span>
          )}
          <ul className="w-full bg-blue-50 border border-blue-200 rounded-md px-3 py-2 text-sm text-blue-900 space-y-1">
            <li><strong>Standard</strong> : à utiliser comme tu veux.</li>
            <li><strong>LTIR</strong> : pour remplacer un joueur mis sur le LTIR. Une fois ce budget épuisé, une LTIR + signature utilise ton budget standard.</li>
            <li>Le ballotage ne compte dans aucun des deux.</li>
          </ul>
        </div>
      )}

      {/* Ballotage gagné en attente de complétion (David, 2026-09-21) */}
      {awardedClaims.filter(c => !cartClaimIds.has(c.id)).map(c => {
        // Date limite claire (David, 2026-12-27) : 23 h 59 le deuxième jour après l'attribution ;
        // bandeau rouge dans les 12 dernières heures.
        const left = hoursLeft(c.completionExpiresAt)
        const urgent = left < 12
        return (
        <div key={c.id} className={`${urgent ? 'bg-red-50 border-red-300' : 'bg-amber-50 border-amber-200'} border rounded-lg p-4 flex flex-wrap items-center gap-3`}>
          <div className="flex-1 min-w-0 text-sm">
            <p className="font-semibold text-amber-800">
              Ballotage gagné : {c.playerName}
              {(c.position || c.teamCode) && (
                <span className="font-normal text-amber-700"> ({[c.position, c.teamCode].filter(Boolean).join(', ')})</span>
              )}
            </p>
            <p className={`mt-1 font-semibold ${urgent ? 'text-red-700' : 'text-amber-900'}`}>
              À compléter d&apos;ici le {formatEndOfDayDeadline(c.completionExpiresAt)}{' '}
              <span className="font-normal">({left < 1 ? "moins d'une heure" : `il reste ${left} h`})</span>
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              Ajoute-le à ton panier et complète au besoin (libération) pour rester conforme. Passé ce délai, l&apos;admin devra intervenir. Tu as changé d&apos;idée ? « Renoncer » le passe au prochain pooler qui l&apos;a réclamé.
            </p>
            <p className="text-xs text-amber-700 mt-1">
              Tu veux qu&apos;il joue tout de suite ? Choisis « Ajouter (Actif) » et mets un joueur de sa position en réserve dans le même panier, même avec une demande de LTIR : tout s&apos;applique d&apos;un coup.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={() => handleAddAwardedClaim(c, 'reserviste')}
              className="bg-amber-600 text-white px-3 py-1.5 rounded text-sm font-medium hover:bg-amber-700">
              Ajouter (Réserviste)
            </button>
            <button onClick={() => handleAddAwardedClaim(c, 'actif')}
              className="border border-amber-300 text-amber-700 px-3 py-1.5 rounded text-sm font-medium hover:bg-amber-100">
              Ajouter (Actif)
            </button>
            {selfPoolerId && (
              <button onClick={() => handleRenounceAwardedClaim(c)} disabled={isPending}
                className="text-amber-700 px-2 py-1.5 rounded text-sm hover:underline disabled:opacity-50">
                Renoncer
              </button>
            )}
          </div>
        </div>
        )
      })}

      {/* Joueurs sur LTIR de retour au jeu, à réintégrer (David, 2026-10-05) */}
      {ltirReturns.filter(w => projected?.ltir.some(e => e.playerId === w.playerId)).map(w => (
        <div key={w.id} className={`rounded-lg p-4 flex flex-wrap items-center gap-3 border ${w.overdue ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
          <div className="flex-1 min-w-0 text-sm">
            <p className={`font-semibold ${w.overdue ? 'text-red-800' : 'text-amber-800'}`}>
              De retour au jeu : {w.playerName}
            </p>
            <p className={`text-xs mt-0.5 ${w.overdue ? 'text-red-700' : 'text-amber-700'}`}>
              {w.firstGameDate && <>Il a joué le {fmtReturnDay(w.firstGameDate)}.{' '}</>}
              {w.overdue
                ? <>Le délai pour le remettre dans ton alignement est dépassé ({fmtReturnDay(w.deadlineDay)}) : fais-le dès que possible, sinon l&apos;admin devra intervenir.</>
                : <>
                    {w.unlockDay && <>Il reste sur ta LTIR jusqu&apos;à la fin de sa durée minimale : tu pourras le réintégrer à partir du {fmtReturnDay(w.unlockDay)}.{' '}</>}
                    Tu as jusqu&apos;au {fmtReturnDay(w.deadlineDay)}{' '}à 23 h 59 pour le remettre dans ton alignement, comme actif ou réserviste. Ajoute au besoin d&apos;autres mouvements au même lot pour rester conforme.
                  </>}
            </p>
          </div>
          <button onClick={() => handlePrepareLtirReturn(w.playerId)}
            className={`px-3 py-1.5 rounded text-sm font-medium text-white shrink-0 ${w.overdue ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'}`}>
            Préparer le retour
          </button>
        </div>
      ))}

      {/* Demandes de LTIR en attente d'approbation admin (David, 2026-09-23) */}
      {pendingLtirRequests.map(r => (
        <div key={r.id} className="bg-sky-50 border border-sky-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-0 text-sm">
            <p className="font-semibold text-sky-800">
              En attente d&apos;approbation : LTIR — {r.ltirPlayerName}
              {r.newPlayerName && <>{' '}+ signature de {r.newPlayerName}{r.newPlayerType && ` (${r.newPlayerType === 'reserviste' ? 'réserviste' : 'actif'})`}</>}
            </p>
            {r.extraLabels.length > 0 && (
              <ul className="text-xs text-sky-800 mt-1 list-disc pl-4">
                {r.extraLabels.map((l, i) => <li key={i}>{l}</li>)}
              </ul>
            )}
            <p className="text-xs text-sky-700 mt-0.5">
              Soumis le {new Date(r.submittedAt).toLocaleDateString('fr-CA')}{' '}— rien ne bouge tant que l&apos;admin n&apos;a pas approuvé. {fmtLtirEffective(r.effectiveAt)}.
            </p>
          </div>
          <button onClick={() => handleCancelLtirRequest(r.id)}
            className="border border-sky-300 text-sky-700 px-3 py-1.5 rounded text-sm font-medium hover:bg-sky-100 shrink-0">
            Annuler la demande
          </button>
        </div>
      ))}

      {/* Changements programmés (David, 2026-12-11) */}
      {roster && scheduledMoves.length > 0 && (
        <ScheduledMovesList moves={scheduledMoves} onCancel={handleCancelScheduled} onEdit={handleEditScheduled}
          editingId={editingMove?.id ?? null} disabled={isPending} />
      )}

      {/* Quand : maintenant ou à une date à venir */}
      {roster && projected && (
        <div className="bg-white rounded-lg shadow p-5 space-y-2">
          <p className="text-sm font-semibold text-gray-700">Quand ?</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="when" checked={!scheduleMode} disabled={!!editingMove} onChange={() => { setScheduleMode(false); setScheduleSuccess(null) }} />
              Maintenant
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="when" checked={scheduleMode} onChange={() => { setScheduleMode(true); setForceDateEnabled(false); setSuccess(false) }} />
              Programmer pour le
            </label>
            <input
              type="date"
              value={scheduleDate}
              min={scheduleWindow?.minDate}
              max={scheduleWindow?.maxDate}
              disabled={!scheduleMode}
              onChange={e => setScheduleDate(e.target.value)}
              className="border border-gray-300 rounded px-3 py-1.5 text-sm disabled:opacity-50"
            />
          </div>
          {editingMove && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 border border-blue-200 rounded p-3 text-sm text-blue-800">
              <span>Tu modifies le changement programmé du {fmtScheduledDay(editingMove.effectiveDate)}. Ajoute ou retire des changements, ou change la date, puis enregistre.</span>
              <button onClick={handleAbandonEdit} disabled={isPending}
                className="text-sm text-blue-700 underline hover:text-blue-900 disabled:opacity-50">Abandonner la modification</button>
            </div>
          )}
          {scheduleMode && (
            <p className="text-xs text-gray-500">
              Changements de statut seulement (actif, réserviste, banque de recrues), jusqu&apos;à {scheduleWindow?.maxDays ?? 7}{' '}jours à l&apos;avance. Ils s&apos;appliquent ce jour-là avant les matchs, avec les règles habituelles vérifiées à nouveau. Tu peux les modifier ou les annuler jusqu&apos;à la veille ; un mouvement immédiat qui touche un de ces joueurs les annule.
            </p>
          )}
        </div>
      )}

      {/* Add-action form */}
      {roster && projected && (
        <div className="bg-white rounded-lg shadow p-5 space-y-4">
          <p className="text-sm font-semibold text-gray-700">Ajouter une action</p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {visibleActions.map(a => (
              <button key={a.type} onClick={() => handleSelectAddType(a.type)}
                className={`text-left px-3 py-2.5 rounded-lg border-2 transition-colors ${
                  addType === a.type ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                }`}
              >
                <p className={`text-xs font-semibold leading-tight ${addType === a.type ? 'text-blue-700' : 'text-gray-800'}`}>{a.label}</p>
                <p className="text-xs text-gray-400 mt-0.5 leading-tight">{a.description}</p>
              </button>
            ))}
          </div>

          {addType && (
            <div className="space-y-4 pt-3 border-t border-gray-100">
              {/* Signing limit warning */}
              {addType === 'sign' && !canAddSign && (
                <p className="text-xs text-red-600">Budget d&apos;agents libres standard épuisé ({totalAlUsed}/{maxSignaturesAl}).</p>
              )}
              {addType === 'ltir_sign' && !canAddLtirSign && (
                <p className="text-xs text-red-600">Budgets d&apos;agents libres épuisés (AL : {totalAlUsed}/{maxSignaturesAl}, LTIR : {totalLtirUsed}/{maxSignaturesLtir}).</p>
              )}
              {renderAddFields()}
              <div className="flex justify-end">
                <button onClick={handleAddToCart} disabled={!isAddReady()}
                  className="bg-green-600 text-white px-4 py-2 rounded font-medium text-sm hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed">
                  Ajouter au panier
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cart */}
      {cart.length > 0 && (
        <div className="bg-white rounded-lg shadow p-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-700">Panier — {cart.length} action{cart.length > 1 ? 's' : ''}</p>
            <button onClick={() => { setCart([]); setError(null) }} className="text-xs text-red-500 hover:text-red-700">Vider</button>
          </div>
          <ul className="divide-y divide-gray-100">
            {cart.map(item => (
              <li key={item.localId} className="flex items-center justify-between py-2.5 text-sm gap-2">
                <span className="text-gray-700 min-w-0">{item.label}</span>
                <button onClick={() => setCart(c => c.filter(i => i.localId !== item.localId))}
                  className="text-gray-400 hover:text-red-500 ml-4 shrink-0 text-xs">Retirer</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Admin date override */}
      {isAdmin && cart.length > 0 && !scheduleMode && (
        <div className="bg-white rounded-lg shadow p-5 space-y-3">
          <div className="flex items-center gap-3">
            <input type="checkbox" id="force-date" checked={forceDateEnabled} onChange={e => setForceDateEnabled(e.target.checked)} className="rounded border-gray-300" />
            <label htmlFor="force-date" className="text-sm text-gray-700">Forcer une date effective</label>
          </div>
          {forceDateEnabled
            ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <input type="date" value={forcedDate} onChange={e => setForcedDate(e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm max-w-xs" />
                  <input type="time" value={forcedTime} onChange={e => setForcedTime(e.target.value)} aria-label="Heure (facultative)" className="border border-gray-300 rounded px-3 py-2 text-sm" />
                  {forcedTime && (
                    <button type="button" onClick={() => setForcedTime('')} className="text-xs text-gray-500 hover:text-gray-700 underline">Sans heure</button>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  {forcedTime
                    ? `Prend effet à ${forcedTime.replace(':', ' h ')} (heure de l'Est) : seuls les matchs commencés après cette heure tiennent compte du changement.`
                    : "Sans heure : prend effet à 8 h (heure de l'Est), avant les matchs de cette date. Si un joueur du panier a déjà bougé plus tard ce jour-là, le lot prend effet juste après ce mouvement."}
                </p>
                {retroactivePlayers.length > 0 && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    Match déjà commencé à cette date pour {retroactivePlayers.map(e => `${e.lastName} (${e.teamCode})`).join(', ')}.
                    {' '}Le changement s&apos;appliquera rétroactivement à {new Set(retroactivePlayers.map(e => e.teamCode)).size > 1 ? 'ces matchs' : 'ce match'}.
                  </p>
                )}
              </>
            )
            : <p className="text-xs text-gray-400">Par défaut : date et heure de la soumission.</p>
          }
        </div>
      )}

      {/* Mise sur LTIR : immédiate si admissible, sinon demande (David, 2026-12-20) */}
      {!isAdmin && cart.some(c => c.type === 'ltir' || c.type === 'ltir_sign') && (
        cart.filter(c => c.type === 'ltir' || c.type === 'ltir_sign').every(isLtirDirect)
          ? (
            <p className="text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3">
              Joueur admissible au LTIR : tout le panier s&apos;applique tout de suite, sans approbation. L&apos;admin en est avisé et pourrait corriger la mise sur LTIR advenant un bogue.
            </p>
          )
          : (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
              Ce joueur n&apos;est pas admissible au LTIR en ce moment : ton panier sera envoyé comme demande à l&apos;admin, qui décidera.
            </p>
          )
      )}

      {/* Submit */}
      {cart.length > 0 && (
        <div className="bg-white rounded-lg shadow p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-gray-600 min-w-0 space-y-1.5">
            <div>
              <span className="font-medium">{poolerName}</span>
              {' — '}{cart.length} action{cart.length > 1 ? 's' : ''}
              {isAdmin && forceDateEnabled && ` — ${forcedDate}${forcedTime ? ` à ${forcedTime.replace(':', ' h ')}` : ''}`}
            </div>
            {/* Composition après le panier (David, 2026-10-11) : savoir si c'est conforme avant de soumettre. */}
            <div className="flex flex-wrap gap-1.5 text-xs">
              {([
                { label: 'Attaquants', n: actifCounts.F, ok: actifCounts.F === 12, target: '12' },
                { label: 'Défenseurs', n: actifCounts.D, ok: actifCounts.D === 6, target: '6' },
                { label: 'Gardiens', n: actifCounts.G, ok: actifCounts.G === 2, target: '2' },
                { label: 'Réservistes', n: projected?.reservistes.length ?? 0, ok: reservistesOk, target: '2 min.' },
              ]).map(c => (
                <span key={c.label} className={`px-2 py-0.5 rounded-full font-medium ${c.ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>
                  {c.label} : {c.n} / {c.target}
                </span>
              ))}
              <span className={`px-2 py-0.5 rounded-full font-medium ${capOver ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-800'}`}>
                Masse : {capFmt(capUsed)} / {capFmt(poolCap)}
              </span>
            </div>
          </div>
          {scheduleMode ? (
            <div className="flex flex-col items-end gap-1 shrink-0">
              <button onClick={handleSchedule} disabled={!canSchedule}
                className="bg-blue-600 text-white px-5 py-2 rounded font-medium text-sm hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed">
                {isPending ? 'En cours...' : editingMove ? 'Enregistrer la modification' : 'Programmer'}
              </button>
              {!cartSchedulable && <span className="text-xs text-red-600">Seuls les changements de statut peuvent être programmés</span>}
            </div>
          ) : (
            <button onClick={handleSubmit} disabled={!canSubmit}
              className="bg-blue-600 text-white px-5 py-2 rounded font-medium text-sm hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shrink-0">
              {isPending ? 'En cours...' : 'Soumettre'}
            </button>
          )}
        </div>
      )}

      {error   && <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">{error}</div>}
      {success && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-sm text-green-700">
          {successIsRequest
            ? "✓ Demande envoyée à l'admin. Tout le panier s'appliquera d'un coup à l'approbation."
            : successLtirDirect
              ? "✓ Mouvements appliqués, mise sur LTIR comprise. L'admin en est avisé et pourrait la corriger advenant un bogue."
              : '✓ Mouvements appliqués avec succès.'}
        </div>
      )}
      {scheduleSuccess && <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-sm text-green-700">✓ {scheduleSuccess}</div>}
      {submitWarning && <div className="bg-orange-50 border border-orange-200 rounded-lg p-4 text-sm text-orange-700">⚠ {submitWarning}</div>}
    </div>
  )

  // "Échanges" seulement sur la vraie page pooler (David, 2026-09-21) — pas dans le hub admin
  // /admin/effectifs?tab=mouvements, où selfPoolerId n'est pas fourni : les Server Actions de
  // proposition/confirmation dérivent le pooler de la session courante (comme Ballotage), donc
  // proposer "au nom" du pooler sélectionné dans le picker Mouvements créerait une transaction
  // au nom réel de l'admin plutôt que du pooler affiché — trompeur, hors scope pour l'instant.
  const availableTabs = tradesOnly ? (['echanges'] as const) : selfPoolerId ? (['mouvements', 'ballotage', 'echanges'] as const) : (['mouvements', 'ballotage'] as const)
  const TAB_LABEL: Record<string, string> = { mouvements: 'Mouvements', ballotage: 'Ballotage', echanges: 'Échanges' }

  const tabs = (
    <div className="flex gap-2 mb-6 border-b border-gray-200 overflow-x-auto">
      {availableTabs.map(tab => (
        <button key={tab} onClick={() => setActiveTab(tab)}
          className={`inline-flex items-center gap-2 px-3 sm:px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap shrink-0 ${
            activeTab === tab ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}>
          {TAB_LABEL[tab]}
          {tab === 'echanges' && <TodoPills todo={{ trades: todo.trades, waivers: 0 }} compact />}
          {tab === 'ballotage' && <TodoPills todo={{ trades: 0, waivers: todo.waivers }} compact />}
        </button>
      ))}
    </div>
  )

  // Colonne « Alignement » (David, 2026-10-02) : l'alignement du pooler, tel qu'il sera après les
  // mouvements du panier — remplace l'ancien bloc « État projeté » et occupe l'espace qui restait
  // vide à droite sur grand écran. Avertissements de conformité seulement quand le panier a du
  // contenu (c'est le résultat de la soumission qui doit être conforme).
  const rosterPreview = roster && projected ? (
    <RosterPreview
      roster={roster}
      projected={projected}
      poolCap={poolCap}
      capUsed={capUsed}
      hasCart={cart.length > 0}
      messages={(cart.length > 0 && (!compositionOk || !reservistesOk || capOver)) || estimatedCapEntries.length > 0 ? (
        <div className="space-y-1">
          {cart.length > 0 && !compositionOk && <p className="text-xs text-red-600">La composition des actifs doit être 12 attaquants / 6 défenseurs / 2 gardiens.</p>}
          {cart.length > 0 && !reservistesOk && <p className="text-xs text-red-600">Minimum 2 réservistes requis.</p>}
          {cart.length > 0 && capOver && <p className="text-xs text-red-600">La masse salariale dépasse le cap du pool ({capFmt(poolCap)}).</p>}
          {estimatedCapEntries.length > 0 && (
            <p className="text-xs text-amber-600 bg-amber-50 rounded px-2 py-1.5">
              Masse salariale estimée pour {estimatedCapEntries.length} joueur{estimatedCapEntries.length > 1 ? 's' : ''}
              {' '}RFA sans contrat ({estimatedCapEntries.map(e => `${e.lastName}, ${e.firstName}`).join(' · ')}) —
              le vrai montant peut différer une fois le contrat signé.
            </p>
          )}
        </div>
      ) : undefined}
    />
  ) : null

  // Ballotage et Échanges : même disposition que Mouvements (David, 2026-10-02) — le contenu de
  // l'onglet à gauche, l'alignement actuel à droite, pour décider avec sa masse salariale et ses
  // compteurs sous les yeux. Pas d'aperçu du résultat ici : le panier ne s'applique qu'à Mouvements.
  const currentRosterPreview = roster ? (
    <RosterPreview roster={roster} projected={roster} poolCap={poolCap} capUsed={computeCap(roster)} hasCart={false} />
  ) : null
  // `wide` (Échanges, David 2026-10-24) : l'alignement en colonne étroite à droite, pour laisser la
  // place aux listes « Tu donnes » / « Tu reçois » (noms et choix de repêchage coupés sinon).
  const tabLayout = (content: React.ReactNode, preview: React.ReactNode = currentRosterPreview, wide = false) => (
    <div className={isAdmin ? '' : wide ? 'max-w-7xl mx-auto' : 'max-w-6xl mx-auto'}>
      {tabs}
      <div className={`grid grid-cols-1 gap-6 items-start ${wide ? 'lg:grid-cols-[minmax(0,1fr)_24rem]' : 'lg:grid-cols-2'}`}>
        {content}
        {preview}
      </div>
    </div>
  )

  // Échanges : effet de la proposition en préparation sur l'alignement (David, 2026-10-02) — les
  // joueurs donnés sortent, les joueurs reçus entrent avec le statut qu'ils ont chez l'autre
  // pooler (le vrai choix actif/réserviste se fait à la confirmation). Aperçu seulement.
  const tradePreview = (() => {
    if (!roster) return null
    const draft = tradeDraft
    if (!draft || (draft.givePlayerIds.length === 0 && draft.receive.length === 0)) return currentRosterPreview
    const given = new Set(draft.givePlayerIds)
    const kept = [...roster.actifs, ...roster.reservistes, ...roster.ltir, ...roster.recrues].filter(e => !given.has(e.playerId))
    const received: RosterEntry[] = draft.receive.map((p, i) => {
      const [lastName, firstName] = p.name.includes(', ') ? p.name.split(', ') : [p.name, '']
      return {
        id: -1 - i, playerId: p.playerId, playerType: p.playerType === 'ltir' ? 'reserviste' : p.playerType, firstName, lastName,
        position: p.position, teamCode: p.teamCode, nhlId: null, capNumber: p.capNumber,
        isEstimatedCap: false, lastDeactivatedAt: null, recrueEligible: p.recrueEligible, injury: null,
      }
    })
    const all = [...kept, ...received]
    const after: RosterForPooler = {
      actifs: all.filter(e => e.playerType === 'actif'),
      reservistes: all.filter(e => e.playerType === 'reserviste'),
      ltir: all.filter(e => e.playerType === 'ltir'),
      recrues: all.filter(e => e.playerType === 'recrue'),
    }
    const counts = after.actifs.reduce((acc, e) => { acc[posCategory(e.position)]++; return acc }, { F: 0, D: 0, G: 0 })
    const cap = computeCap(after)
    const compoOk = counts.F === 12 && counts.D === 6 && counts.G === 2
    const resOk = after.reservistes.length >= 2
    return (
      <RosterPreview
        roster={roster}
        projected={after}
        poolCap={poolCap}
        capUsed={cap}
        hasCart
        previewTitle="Alignement après l'échange"
        removedTitle="Donnés dans l'échange"
        messages={(!compoOk || !resOk || cap > poolCap) ? (
          <div className="space-y-1">
            {!compoOk && <p className="text-xs text-amber-700">Après l&apos;échange, les actifs ne feraient plus 12 attaquants / 6 défenseurs / 2 gardiens : tu devras ajuster à la confirmation.</p>}
            {!resOk && <p className="text-xs text-amber-700">Après l&apos;échange, il resterait moins de 2 réservistes.</p>}
            {cap > poolCap && <p className="text-xs text-red-600">Après l&apos;échange, la masse salariale dépasserait le cap du pool ({capFmt(poolCap)}).</p>}
          </div>
        ) : undefined}
      />
    )
  })()

  if (activeTab === 'ballotage') {
    return tabLayout(<BallotageTab saisonId={saisonId} />)
  }

  if (activeTab === 'echanges' && selfPoolerId) {
    return tabLayout(<TradeOffersTab saisonId={saisonId} selfPoolerId={selfPoolerId} poolCap={poolCap} onDraftChange={setTradeDraft} prefill={tradePrefill} />, tradePreview, true)
  }

  // Pooler : formulaire et alignement côte à côte sur grand écran, empilés sinon.
  if (!isAdmin) {
    return (
      <div className="max-w-6xl mx-auto">
        {tabs}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {mainContent}
          {rosterPreview}
        </div>
      </div>
    )
  }

  // Admin : formulaire, alignement et historique en trois colonnes sur très grand écran ;
  // l'historique passe dessous entre lg et xl, tout s'empile sur téléphone (la colonne de 320 px
  // écrasait le formulaire — David, 2026-09-28).
  return (
    <div>
      {tabs}
      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_20rem] gap-6 items-start">
        {mainContent}
        {rosterPreview}
        <div className="lg:col-span-2 2xl:col-span-1">
          <MovementHistoryPanel poolerId={poolerId || null} poolerName={poolerName} refreshKey={historyRefresh} saisonId={saisonId} excludePreseason fullWidth />
        </div>
      </div>
    </div>
  )
}


// Changements programmés du pooler (David, 2026-12-11) : en attente (annulables jusqu'à la veille)
// et résolus des 7 derniers jours.
const SCHEDULED_STATUS: Record<ScheduledMoveView['status'], { label: string; cls: string }> = {
  pending:   { label: 'Programmé', cls: 'bg-blue-100 text-blue-800' },
  applying:  { label: 'En cours', cls: 'bg-blue-100 text-blue-800' },
  applied:   { label: 'Appliqué', cls: 'bg-green-100 text-green-800' },
  cancelled: { label: 'Annulé', cls: 'bg-gray-100 text-gray-600' },
  failed:    { label: 'Refusé', cls: 'bg-red-100 text-red-700' },
}

function fmtScheduledDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-CA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
}

function ScheduledMovesList({ moves, onCancel, onEdit, editingId, disabled }: {
  moves: ScheduledMoveView[]
  onCancel: (move: ScheduledMoveView) => void
  onEdit: (move: ScheduledMoveView) => void
  editingId: number | null
  disabled: boolean
}) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
  return (
    <div className="bg-white rounded-lg shadow p-5 space-y-3">
      <p className="text-sm font-semibold text-gray-700">Changements programmés</p>
      <ul className="space-y-3">
        {moves.map(m => {
          const st = SCHEDULED_STATUS[m.status]
          return (
            <li key={m.id} className="border border-gray-100 rounded p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-gray-800 first-letter:uppercase">{fmtScheduledDay(m.effectiveDate)}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${st.cls}`}>{st.label}</span>
                </div>
                {m.status === 'pending' && m.effectiveDate > today && (
                  editingId === m.id ? (
                    <span className="text-xs text-blue-700 font-medium">En cours de modification</span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button onClick={() => onEdit(m)} disabled={disabled}
                        className="border border-blue-300 text-blue-700 px-3 py-1.5 rounded text-sm font-medium hover:bg-blue-50 disabled:opacity-50">
                        Modifier
                      </button>
                      <button onClick={() => onCancel(m)} disabled={disabled}
                        className="border border-red-300 text-red-700 px-3 py-1.5 rounded text-sm font-medium hover:bg-red-50 disabled:opacity-50">
                        Annuler
                      </button>
                    </div>
                  )
                )}
              </div>
              <ul className="text-sm text-gray-700 space-y-0.5">
                {m.items.map(i => (
                  <li key={i.entryId}>
                    {i.playerName}{i.teamCode && <span className="text-xs text-gray-400 ml-1">{i.teamCode}</span>}
                    {' : '}{STATUS_LABEL[i.oldType] ?? i.oldType} → {STATUS_LABEL[i.newType] ?? i.newType}
                  </li>
                ))}
              </ul>
              {m.resultMessage && m.status !== 'pending' && (
                <p className={`text-xs ${m.status === 'failed' ? 'text-red-700' : 'text-gray-500'}`}>{m.resultMessage}</p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
