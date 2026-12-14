'use client'

import { useState } from 'react'
import type { NextSeasonInfo, SimRosterEntry } from './actions'

// Regroupe l'alignement RÉEL (non simulé) par position — pour la colonne "Alignement actuel"
// en lecture seule (David, 2026-09-21), affichée à côté du panneau simulé pour ne plus avoir à
// deviner l'état de départ derrière les lignes biffées.
export function groupRosterEntries(roster: SimRosterEntry[]): { label: string; entries: SimRosterEntry[] }[] {
  const groups: { label: string; match: (e: SimRosterEntry) => boolean }[] = [
    { label: 'Attaquants', match: e => e.player_type === 'actif' && posBucket(e.position) === 'forward' },
    { label: 'Défenseurs', match: e => e.player_type === 'actif' && posBucket(e.position) === 'defense' },
    { label: 'Gardiens', match: e => e.player_type === 'actif' && posBucket(e.position) === 'goalie' },
    { label: 'Réservistes', match: e => e.player_type === 'reserviste' },
    { label: 'LTIR', match: e => e.player_type === 'ltir' },
  ]
  return groups
    .map(g => ({ label: g.label, entries: roster.filter(g.match).sort((a, b) => b.cap_number - a.cap_number) }))
    .filter(g => g.entries.length > 0)
}

// 'recrue' : remis en banque de recrues, hors masse et hors composition (David, 2026-11-16) —
// offert seulement aux joueurs admissibles (SimEntry.bankEligible).
export type PlayerType = 'actif' | 'reserviste' | 'ltir' | 'recrue'

export type FreeAgent = {
  id: number
  first_name: string
  last_name: string
  position: string | null
  cap_number: number
  playerType: PlayerType
  // Nom du pooler d'origine — soit parce que le joueur était déjà possédé au moment de la
  // recherche (voir searchSimulationPlayersAction), soit parce qu'il arrive d'un envoi depuis
  // l'autre panneau de l'onglet Transaction (David, 2026-09-14 suite). null = agent libre.
  ownerName: string | null
  // Pourrait aller en banque de recrues : agent libre sous ELC, ou joueur encore protégé chez
  // le pooler qui l'envoie (onglet Transaction).
  bankEligible?: boolean
  next?: NextSeasonInfo
}

export type RecrueOption = { roster_id: number; player_id: number; name: string; position: string | null; cap_number: number; next?: NextSeasonInfo }

const NO_NEXT: NextSeasonInfo = { cap: 0, status: null, bankEligible: false }

// Alignement et banque vus avec les salaires de la saison suivante (David, 2026-12-12).
export const rosterForNext = (roster: SimRosterEntry[]): SimRosterEntry[] =>
  roster.map(e => ({ ...e, cap_number: e.next.cap, isEstimatedCap: false, bankEligible: e.next.bankEligible }))
export const recruesForNext = (recrues: RecrueOption[]): RecrueOption[] =>
  recrues.map(r => ({ ...r, cap_number: r.next?.cap ?? 0 }))

/** « RFA à signer », « UFA à signer » ou « Sans contrat ». */
export const unsignedLabel = (status: NextSeasonInfo['status']) => (status ? `${status} à signer` : 'Sans contrat')

export type SimEntry = {
  key: string
  playerId: number
  playerName: string
  firstName: string
  lastName: string
  position: string | null
  capNumber: number
  playerType: PlayerType
  removedFlag: boolean
  kind: 'current' | 'recrue' | 'fa'
  ownerName?: string | null
  // Seuls les joueurs déjà réellement dans l'alignement (kind='current') peuvent être "envoyés"
  // à l'autre pooler dans l'onglet Transaction — un agent libre/une recrue tout juste ajoutés
  // en simulation ne sont pas encore "à toi" pour de vrai.
  canSend: boolean
  // Option « Rec. » offerte (protection recrue du pool, isRookieProtected côté serveur).
  bankEligible: boolean
  // Valeurs des deux saisons, peu importe celle affichée — pour un envoi à l'autre pooler.
  currentCap: number
  currentBankEligible: boolean
  next: NextSeasonInfo
  // Saison suivante affichée et aucun contrat signé : compte 0 $.
  unsigned: boolean
  // Saison suivante affichée, aucun contrat signé, salaire fictif choisi par le pooler.
  fictional: boolean
}

// Salaires fictifs de la saison suivante, par joueur. Partagés entre les deux panneaux de l'onglet
// Transaction : le montant suit le joueur quand on l'envoie à l'autre pooler (David, 2026-12-14).
export type FictionalCaps = Map<number, number>
type SetFictionalCaps = (update: (prev: FictionalCaps) => FictionalCaps) => void
const NO_FICTIONAL: FictionalCaps = new Map()

export function posBucket(position: string | null): 'forward' | 'defense' | 'goalie' {
  const pos = (position ?? '').toUpperCase()
  if (pos.includes('G')) return 'goalie'
  if (pos.includes('D')) return 'defense'
  return 'forward'
}

// Regroupe l'alignement courant + les ajouts simulés (recrues activées, joueurs ajoutés) en une
// seule vue par position/réserve/LTIR, selon le statut choisi pour chaque entrée.
export function groupSimEntries(entries: SimEntry[]): { label: string; entries: SimEntry[] }[] {
  const groups: { label: string; match: (e: SimEntry) => boolean }[] = [
    { label: 'Attaquants', match: e => e.playerType === 'actif' && posBucket(e.position) === 'forward' },
    { label: 'Défenseurs', match: e => e.playerType === 'actif' && posBucket(e.position) === 'defense' },
    { label: 'Gardiens', match: e => e.playerType === 'actif' && posBucket(e.position) === 'goalie' },
    { label: 'Réservistes', match: e => e.playerType === 'reserviste' },
    { label: 'LTIR', match: e => e.playerType === 'ltir' },
    { label: 'Banque de recrues', match: e => e.playerType === 'recrue' },
  ]
  return groups
    .map(g => ({ label: g.label, entries: entries.filter(g.match).sort((a, b) => b.capNumber - a.capNumber) }))
    .filter(g => g.entries.length > 0)
}

// État d'une simulation pour UN pooler (retirer/changer de statut ses joueurs actuels, ajouter
// un agent libre ou une recrue de sa banque) — instancié une fois pour "Mon alignement", deux
// fois (soi + l'autre pooler) pour l'onglet Transaction (David, 2026-09-14 suite). L'envoi d'un
// joueur d'un panneau à l'autre se fait en combinant les actions des deux instances (voir
// SimulationTool.tsx, sendEntry) — pas géré ici, ce hook ne connaît que son propre pooler.
// `nextView` : salaires, protection et plafond de la saison suivante — les ajouts et retraits
// sont les mêmes pour les deux saisons.
export function useSimState(
  roster: SimRosterEntry[], recruePlayers: RecrueOption[],
  nextView = false, fictionalCaps: FictionalCaps = NO_FICTIONAL, setFictionalCaps?: SetFictionalCaps,
) {
  const [removed, setRemoved] = useState<Set<number>>(new Set())
  const [added, setAdded] = useState<FreeAgent[]>([])
  const [addedRecrues, setAddedRecrues] = useState<Map<number, PlayerType>>(new Map())
  const [currentTypeOverrides, setCurrentTypeOverrides] = useState<Map<number, PlayerType>>(new Map())

  const toggleRemove = (playerId: number) => {
    setRemoved(prev => {
      const next = new Set(prev)
      next.has(playerId) ? next.delete(playerId) : next.add(playerId)
      return next
    })
  }
  const setCurrentType = (playerId: number, t: PlayerType) => {
    setCurrentTypeOverrides(prev => { const next = new Map(prev); next.set(playerId, t); return next })
  }
  const addFA = (fa: Omit<FreeAgent, 'playerType'> & { playerType?: PlayerType }) => {
    setAdded(prev => prev.some(a => a.id === fa.id) ? prev : [...prev, { ...fa, playerType: fa.playerType ?? 'actif' }])
  }
  const removeAdded = (id: number) => setAdded(prev => prev.filter(a => a.id !== id))
  const setFAType = (id: number, t: PlayerType) => setAdded(prev => prev.map(a => a.id === id ? { ...a, playerType: t } : a))

  const addRecrue = (playerId: number) => setAddedRecrues(prev => { const next = new Map(prev); next.set(playerId, 'actif'); return next })
  const removeRecrue = (playerId: number) => setAddedRecrues(prev => { const next = new Map(prev); next.delete(playerId); return next })
  const setRecrueType = (playerId: number, t: PlayerType) => setAddedRecrues(prev => { const next = new Map(prev); next.set(playerId, t); return next })

  const reset = () => {
    setRemoved(new Set()); setAdded([]); setAddedRecrues(new Map()); setCurrentTypeOverrides(new Map())
  }

  const restore = (data: {
    removed: number[]
    added: FreeAgent[]
    addedRecrues: { id: number; playerType: PlayerType }[]
    currentTypeOverrides: { playerId: number; playerType: PlayerType }[]
  }) => {
    setRemoved(new Set(data.removed))
    setAdded(data.added)
    setAddedRecrues(new Map(data.addedRecrues.map(r => [r.id, r.playerType])))
    setCurrentTypeOverrides(new Map((data.currentTypeOverrides ?? []).map(o => [o.playerId, o.playerType])))
  }

  type RawEntry = Omit<SimEntry, 'capNumber' | 'bankEligible' | 'unsigned' | 'fictional'>
  const toView = (e: RawEntry): SimEntry => {
    // Un vrai contrat l'emporte toujours sur un salaire fictif.
    const fictionalCap = nextView && e.next.cap <= 0 ? fictionalCaps.get(e.playerId) ?? 0 : 0
    const bankEligible = nextView ? e.next.bankEligible : e.currentBankEligible
    return {
      ...e,
      capNumber: nextView ? e.next.cap || fictionalCap : e.currentCap,
      bankEligible,
      // Protection terminée la saison suivante : le joueur doit être activé (règle du pool).
      playerType: nextView && e.playerType === 'recrue' && !bankEligible ? 'actif' : e.playerType,
      unsigned: nextView && e.next.cap <= 0 && fictionalCap <= 0,
      fictional: fictionalCap > 0,
    }
  }

  const current: RawEntry[] = roster.map(e => ({
    key: `cur-${e.player_id}`, playerId: e.player_id, playerName: e.playerName,
    firstName: e.firstName, lastName: e.lastName,
    position: e.position, currentCap: e.cap_number, next: e.next,
    playerType: currentTypeOverrides.get(e.player_id)
      ?? (e.player_type === 'reserviste' ? 'reserviste' : e.player_type === 'ltir' ? 'ltir' : 'actif'),
    removedFlag: removed.has(e.player_id), kind: 'current', canSend: true, currentBankEligible: e.bankEligible,
  }))
  const recrue: RawEntry[] = recruePlayers
    .filter(r => addedRecrues.has(r.player_id))
    .map(r => {
      const [lastName, firstName] = r.name.split(', ')
      return {
        key: `rec-${r.player_id}`, playerId: r.player_id, playerName: r.name,
        firstName: firstName ?? '', lastName: lastName ?? r.name,
        position: r.position, currentCap: r.cap_number, next: r.next ?? NO_NEXT,
        playerType: addedRecrues.get(r.player_id)!, removedFlag: false, kind: 'recrue' as const, canSend: false, currentBankEligible: true,
      }
    })
  const fa: RawEntry[] = added.map(a => ({
    key: `fa-${a.id}`, playerId: a.id, playerName: `${a.last_name}, ${a.first_name}`,
    firstName: a.first_name, lastName: a.last_name,
    position: a.position, currentCap: a.cap_number ?? 0, next: a.next ?? NO_NEXT,
    playerType: a.playerType, removedFlag: false, kind: 'fa' as const, ownerName: a.ownerName, canSend: false,
    currentBankEligible: a.bankEligible ?? false,
  }))

  const entries = [...current, ...recrue, ...fa].map(toView)
  const activeEntries = entries.filter(e => !e.removedFlag)
  // LTIR et banque de recrues : hors masse.
  const capUsed = activeEntries.filter(e => e.playerType !== 'ltir' && e.playerType !== 'recrue').reduce((s, e) => s + e.capNumber, 0)
  // Actifs et réservistes sans contrat pour la saison affichée (toujours 0 en saison actuelle).
  const unsignedCount = activeEntries.filter(e => e.unsigned && e.playerType !== 'ltir' && e.playerType !== 'recrue').length
  const fictionalEntries = activeEntries.filter(e => e.fictional && e.playerType !== 'ltir' && e.playerType !== 'recrue')
  const fictionalCount = fictionalEntries.length
  const fictionalTotal = fictionalEntries.reduce((s, e) => s + e.capNumber, 0)
  // Joueurs à qui donner un salaire fictif (la banque de recrues est hors masse). Ordre fixe, pour
  // qu'une ligne ne se déplace pas pendant qu'on ajuste son montant.
  const fictionalCandidates = activeEntries
    .filter(e => (e.unsigned || e.fictional) && e.playerType !== 'recrue')
    .sort((a, b) => b.currentCap - a.currentCap || a.playerName.localeCompare(b.playerName))
  const setFictional = (caps: [number, number][]) => setFictionalCaps?.(prev => {
    const next = new Map(prev)
    for (const [id, cap] of caps) {
      if (cap > 0) next.set(id, cap)
      else next.delete(id)
    }
    return next
  })
  const counts = {
    forward: activeEntries.filter(e => e.playerType === 'actif' && posBucket(e.position) === 'forward').length,
    defense: activeEntries.filter(e => e.playerType === 'actif' && posBucket(e.position) === 'defense').length,
    goalie: activeEntries.filter(e => e.playerType === 'actif' && posBucket(e.position) === 'goalie').length,
    reserviste: activeEntries.filter(e => e.playerType === 'reserviste').length,
    ltir: activeEntries.filter(e => e.playerType === 'ltir').length,
    recrue: activeEntries.filter(e => e.playerType === 'recrue').length,
  }
  const touched = removed.size > 0 || added.length > 0 || addedRecrues.size > 0 || currentTypeOverrides.size > 0 || fictionalCount > 0

  // Bouton « Réinitialiser » : les salaires fictifs de ce panneau aussi.
  const resetAll = () => { setFictional(entries.map(e => [e.playerId, 0])); reset() }

  return {
    entries, counts, capUsed, unsignedCount, touched,
    fictionalCandidates, fictionalCount, fictionalTotal, setFictional, resetAll,
    removed, added, addedRecrues, currentTypeOverrides,
    toggleRemove, setCurrentType, addFA, removeAdded, setFAType, addRecrue, removeRecrue, setRecrueType, reset, restore,
  }
}

export type SimState = ReturnType<typeof useSimState>
