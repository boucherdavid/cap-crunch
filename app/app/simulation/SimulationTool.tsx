'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  loadRosterForSimulationAction, listScenariosAction, loadScenarioAction,
  saveScenarioAction, deleteScenarioAction, listOtherPoolersAction, loadRecrueBankForPoolerAction,
  loadPlayerByIdAction, loadRosterAtDateAction, loadSeasonPointsAction, loadRealPointsAction,
  type SimRosterEntry, type ScenarioData, type SimBase,
} from './actions'
import { listTeamsAction } from '../repechage-agents-libres/actions'
import { useSimState, groupRosterEntries, rosterForNext, recruesForNext, unsignedLabel, type FictionalCaps, type RecrueOption, type SimEntry } from './useSimState'
import SimPanel from './SimPanel'
import SimMobile from './SimMobile'
import { nextSeasonOf } from '@/lib/capUtils'
import WatchlistPanel from '@/components/WatchlistPanel'

const fmt = (n: number) =>
  new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
const DASH = '—'
const fmtPts = (n: number) => new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 1 }).format(n)
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', timeZone: 'America/Toronto' })

type SimFrom = 'depart' | 'current' | 'empty'
const baseKeyOf = (b: SimBase) => (b.kind === 'date' ? `date:${b.date}` : b.kind)

export type PointsById = Record<number, { points: number; games: number }>

// Colonne de référence en lecture seule (David, 2026-09-21) — l'alignement RÉEL, sans aucun
// toggle ni bouton, affiché à côté du panneau simulé (onglet "Mon alignement" seulement) pour
// comparer d'un coup d'œil sans avoir à se souvenir de l'état de départ derrière les lignes
// biffées du panneau simulé.
function CurrentRosterColumn({ roster, title, points, nextView }: { roster: SimRosterEntry[]; title: string; points: PointsById; nextView: boolean }) {
  return (
    <div>
      <h3 className="font-semibold text-gray-800 mb-3">{title}</h3>
      {roster.length === 0 && <p className="text-sm text-gray-400">Aucun joueur — la simulation part de zéro.</p>}
      <div className="space-y-2">
        {groupRosterEntries(roster).map(group => (
          <div key={group.label}>
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-0.5">{group.label}</p>
            <div className="space-y-1">
              {group.entries.map(e => (
                <div key={e.roster_id} className="flex items-center justify-between text-sm py-1 text-gray-600">
                  <span className="truncate"><span className="text-gray-400 mr-1">{e.position ?? DASH}</span>{e.playerName}</span>
                  <span className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-gray-400 w-12 text-right" title="Points cette saison, tous ses matchs">
                      {points[e.player_id] ? `${fmtPts(points[e.player_id].points)} pts` : ''}
                    </span>
                    <span className="text-gray-500">
                      {e.cap_number > 0 ? fmt(e.cap_number) : nextView ? <span className="text-xs text-amber-600">{unsignedLabel(e.next.status)}</span> : DASH}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

type Scenario = { id: number; name: string; updated_at: string }
type Tab = 'moi' | 'transaction'

// Combine le retrait chez la source et l'arrivée chez la destination — un échange, c'est
// exactement ça (David, 2026-09-14 suite). Réservé aux joueurs kind='current' (canSend) : un
// agent libre ou une recrue tout juste ajoutés en simulation ne sont pas "à toi" pour de vrai.
function sendEntry(entry: SimEntry, from: ReturnType<typeof useSimState>, to: ReturnType<typeof useSimState>, fromLabel: string) {
  from.toggleRemove(entry.playerId)
  to.addFA({
    id: entry.playerId, first_name: entry.firstName, last_name: entry.lastName,
    position: entry.position, cap_number: entry.currentCap, ownerName: fromLabel, bankEligible: entry.currentBankEligible,
    next: entry.next,
  })
}

export default function SimulationTool({
  me, isAdmin = false, saisonId, season, seasonStart, preloadPlayerId, preloadTrade,
}: {
  me: { id: string; name: string }
  // Admin : peut simuler avec l'alignement d'un autre pooler (David, 2026-10-13) — à titre
  // informatif seulement, pour répondre à un pooler qui n'a pas accès à l'application.
  isAdmin?: boolean
  saisonId: number
  season: string
  // Date de début de la saison du pool — date proposée pour « Alignement au… » (David, 2026-12-07).
  seasonStart: string | null
  // Pré-remplit "Mon alignement" avec ce joueur en simulation (lien "Analyser" depuis l'onglet
  // Ballotage de /gestion-effectifs, David 2026-09-21) — pour évaluer l'impact d'une réclamation
  // avant de s'engager, sans rien soumettre pour de vrai.
  preloadPlayerId?: number
  // Ouvre l'onglet Transaction avec ce pooler et son joueur déjà envoyé chez moi (bouton
  // « Simuler une transaction » de la fiche joueur, David 2026-10-19).
  preloadTrade?: { otherId: string; playerId: number }
}) {
  const [tab, setTab] = useState<Tab>(preloadTrade ? 'transaction' : 'moi')

  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  // Alignement actuel, gardé comme référence fixe peu importe le point de départ (David, 2026-12-07).
  const [currentRoster, setCurrentRoster] = useState<SimRosterEntry[]>([])
  const [myRecrue, setMyRecrue] = useState<RecrueOption[]>([])
  const [poolCap, setPoolCap] = useState(0)
  const [nextPoolCap, setNextPoolCap] = useState<number | null>(null)
  const [teams, setTeams] = useState<{ code: string; name: string }[]>([])
  // Salaires et plafond de la saison suivante, pour planifier (David, 2026-12-12).
  const nextSeason = nextSeasonOf(season)
  const [nextView, setNextView] = useState(false)
  const [fictionalCaps, setFictionalCaps] = useState<FictionalCaps>(new Map())


  // Pooler dont l'alignement est simulé : soi-même, ou un autre pooler choisi par l'admin.
  const [subjectId, setSubjectId] = useState(me.id)
  const isOtherSubject = subjectId !== me.id

  // Alignement de départ (à une date, par défaut le début de la saison) et point de départ de
  // l'alignement simulé : le départ, l'actuel ou un alignement vide (David, 2026-12-07).
  const defaultDate = seasonStart ?? new Date().toISOString().slice(0, 10)
  const [departDate, setDepartDate] = useState(defaultDate)
  const [dateInput, setDateInput] = useState(defaultDate)
  const [departRoster, setDepartRoster] = useState<SimRosterEntry[]>([])
  const [departLoadedFor, setDepartLoadedFor] = useState<string | null>(null)
  const [simFrom, setSimFrom] = useState<SimFrom>('current')
  const base: SimBase = simFrom === 'depart' ? { kind: 'date', date: departDate } : { kind: simFrom === 'empty' ? 'empty' : 'current' }
  const baseKey = baseKeyOf(base)

  const myRoster = useMemo(
    () => (simFrom === 'empty' ? [] : simFrom === 'depart' ? departRoster : currentRoster),
    [simFrom, departRoster, currentRoster],
  )
  const myState = useSimState(myRoster, myRecrue, nextView, fictionalCaps, setFictionalCaps)

  useEffect(() => {
    setLoading(true)
    setLoadErr(null)
    Promise.all([
      loadRosterForSimulationAction(saisonId, subjectId),
      loadRecrueBankForPoolerAction(saisonId, subjectId),
      listTeamsAction(),
    ]).then(([rosterRes, recrueRes, teamsRes]) => {
      if (rosterRes.error || !rosterRes.roster) {
        setLoadErr(rosterRes.error ?? "Impossible de charger l'alignement.")
      } else {
        setCurrentRoster(rosterRes.roster)
        setPoolCap(rosterRes.poolCap ?? 0)
        setNextPoolCap(rosterRes.nextPoolCap ?? null)
      }
      setMyRecrue(recrueRes.players)
      setTeams(teamsRes.teams)
      setLoading(false)
    })
  }, [saisonId, subjectId])

  const [departErr, setDepartErr] = useState<string | null>(null)
  useEffect(() => {
    setDepartLoadedFor(null)
    setDepartErr(null)
    loadRosterAtDateAction(saisonId, subjectId, departDate).then(res => {
      if (res.error || !res.roster) { setDepartErr(res.error ?? "Impossible de charger l'alignement à cette date."); return }
      setDepartRoster(res.roster)
      setDepartLoadedFor(`${subjectId}|${departDate}`)
    })
  }, [saisonId, subjectId, departDate])
  const departReady = departLoadedFor === `${subjectId}|${departDate}`
  // L'alignement simulé est prêt quand son point de départ est chargé.
  const simReady = !loading && (simFrom !== 'depart' || departReady)

  const resetSim = () => {
    myState.reset()
    setActiveScenarioId(null); setSaveAsName(''); setScenarioMsg(null)
  }
  const handlePickSimFrom = (next: SimFrom) => { resetSim(); setSimFrom(next) }
  const handlePickDepartDate = (date: string) => {
    // Le simulé ne repart à zéro que s'il est construit à partir du départ.
    if (simFrom === 'depart') resetSim()
    setDepartDate(date)
  }

  // Scénario sauvegardé avec un autre point de départ : appliqué une fois ce point de départ chargé.
  const [pendingRestore, setPendingRestore] = useState<{ data: ScenarioData; key: string } | null>(null)
  useEffect(() => {
    if (!simReady || !pendingRestore || pendingRestore.key !== baseKey) return
    myState.restore({ ...pendingRestore.data, currentTypeOverrides: pendingRestore.data.currentTypeOverrides ?? [] })
    setPendingRestore(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simReady, pendingRestore, baseKey])

  // Points réels du pooler cette saison, pour comparer.
  const [realPoints, setRealPoints] = useState<number | null>(null)
  useEffect(() => {
    setRealPoints(null)
    loadRealPointsAction(saisonId, subjectId).then(res => setRealPoints(res.points)).catch(() => setRealPoints(null))
  }, [saisonId, subjectId])

  // Ajoute automatiquement le joueur pré-rempli (lien "Analyser" depuis Ballotage) une fois
  // l'alignement chargé — une seule fois, même si l'effet ré-exécute (David, 2026-09-21).
  const [preloadDone, setPreloadDone] = useState(false)
  useEffect(() => {
    if (loading || preloadDone || !preloadPlayerId) return
    setPreloadDone(true)
    loadPlayerByIdAction(saisonId, preloadPlayerId).then(res => {
      const p = res.player
      if (p) myState.addFA({ id: p.id, first_name: p.first_name, last_name: p.last_name, position: p.position, cap_number: p.cap_number, ownerName: p.owner_name, bankEligible: p.is_elc, next: p.next })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, preloadDone, preloadPlayerId, saisonId])

  const handleSimulateFromList = (playerId: number) => {
    loadPlayerByIdAction(saisonId, playerId).then(res => {
      const p = res.player
      if (p) myState.addFA({ id: p.id, first_name: p.first_name, last_name: p.last_name, position: p.position, cap_number: p.cap_number, ownerName: p.owner_name, bankEligible: p.is_elc, next: p.next })
    })
  }

  // ── Scénarios sauvegardés (onglet "Mon alignement" seulement) — David, 2026-09-14.
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [activeScenarioId, setActiveScenarioId] = useState<number | null>(null)
  const [saveAsName, setSaveAsName] = useState('')
  const [scenarioBusy, setScenarioBusy] = useState(false)
  const [scenarioMsg, setScenarioMsg] = useState<string | null>(null)

  const refreshScenarios = () => { listScenariosAction(saisonId).then(res => setScenarios(res.scenarios)) }
  useEffect(() => { refreshScenarios() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [saisonId])

  const handleLoadScenario = async (id: number) => {
    if (!id) { myState.reset(); setFictionalCaps(new Map()); setActiveScenarioId(null); setSaveAsName(''); setScenarioMsg(null); return }
    setScenarioBusy(true); setScenarioMsg(null)
    const res = await loadScenarioAction(id)
    setScenarioBusy(false)
    if (res.error || !res.data) { setScenarioMsg(res.error ?? 'Erreur de chargement.'); return }
    const savedBase: SimBase = res.data.base ?? { kind: 'current' }
    const savedKey = baseKeyOf(savedBase)
    // Date de départ du scénario : celle de son point de départ, sinon celle gardée à part.
    const savedDepart = savedBase.kind === 'date' ? savedBase.date : res.data.departDate
    if (savedDepart && savedDepart !== departDate) { setDateInput(savedDepart); setDepartDate(savedDepart) }
    if (savedKey !== baseKey || (savedBase.kind === 'date' && savedBase.date !== departDate)) {
      myState.reset()
      setSimFrom(savedBase.kind === 'date' ? 'depart' : savedBase.kind)
      setPendingRestore({ data: res.data, key: savedKey })
    } else {
      myState.restore({ ...res.data, currentTypeOverrides: res.data.currentTypeOverrides ?? [] })
    }
    setFictionalCaps(new Map(res.data.fictionalCaps ?? []))
    if (res.data.salarySeason) setNextView(res.data.salarySeason === nextSeason)
    setActiveScenarioId(id)
    setSaveAsName(scenarios.find(s => s.id === id)?.name ?? '')
  }

  const handleSaveScenario = async () => {
    if (!saveAsName.trim()) { setScenarioMsg('Donne un nom au scénario.'); return }
    setScenarioBusy(true); setScenarioMsg(null)
    const data: ScenarioData = {
      removed: Array.from(myState.removed),
      added: myState.added,
      addedRecrues: Array.from(myState.addedRecrues.entries()).map(([id, playerType]) => ({ id, playerType })),
      currentTypeOverrides: Array.from(myState.currentTypeOverrides.entries()).map(([playerId, playerType]) => ({ playerId, playerType })),
      base,
      departDate,
      salarySeason: nextView ? nextSeason : season,
      fictionalCaps: Array.from(fictionalCaps.entries()),
    }
    const res = await saveScenarioAction(saisonId, saveAsName, data)
    setScenarioBusy(false)
    if (res.error) { setScenarioMsg(res.error); return }
    setActiveScenarioId(res.id ?? null)
    setScenarioMsg('Scénario sauvegardé.')
    refreshScenarios()
  }

  const handleDeleteScenario = async () => {
    if (!activeScenarioId) return
    if (!window.confirm(`Supprimer le scénario « ${saveAsName} » ?`)) return
    setScenarioBusy(true); setScenarioMsg(null)
    const res = await deleteScenarioAction(activeScenarioId)
    setScenarioBusy(false)
    if (res.error) { setScenarioMsg(res.error); return }
    myState.reset(); setFictionalCaps(new Map()); setActiveScenarioId(null); setSaveAsName('')
    refreshScenarios()
  }

  // ── Onglet Transaction — David, 2026-09-14 suite.
  const [otherPoolers, setOtherPoolers] = useState<{ id: string; name: string }[]>([])
  const [otherId, setOtherId] = useState('')
  const [otherLoading, setOtherLoading] = useState(false)
  const [otherRoster, setOtherRoster] = useState<SimRosterEntry[]>([])
  const [otherRecrue, setOtherRecrue] = useState<RecrueOption[]>([])
  const [otherPoolCap, setOtherPoolCap] = useState(0)

  const otherState = useSimState(otherRoster, otherRecrue, nextView, fictionalCaps, setFictionalCaps)

  useEffect(() => {
    listOtherPoolersAction().then(res => setOtherPoolers(res.poolers))
  }, [])

  const handlePickOther = (id: string) => {
    setOtherId(id)
    // Seul otherState est remis à zéro — son contenu appartenait au pooler précédemment
    // sélectionné, plus pertinent une fois qu'on change de cible. myState reste intact : un
    // envoi déjà fait vers l'ancien pooler (ou un test dans l'onglet "Mon alignement") doit
    // survivre au changement de cible, pas être effacé silencieusement.
    otherState.reset()
    if (!id) { setOtherRoster([]); setOtherRecrue([]); return }
    setOtherLoading(true)
    Promise.all([
      loadRosterForSimulationAction(saisonId, id),
      loadRecrueBankForPoolerAction(saisonId, id),
    ]).then(([rosterRes, recrueRes]) => {
      setOtherRoster(rosterRes.roster ?? [])
      setOtherPoolCap(rosterRes.poolCap ?? 0)
      setOtherRecrue(recrueRes.players)
      setOtherLoading(false)
    })
  }

  const otherName = otherPoolers.find(p => p.id === otherId)?.name ?? ''

  // Points de la saison de chaque joueur affiché (David, 2026-12-07) — seulement ceux pas encore
  // lus, à la demande : rien n'est relu en ajoutant ou retirant un joueur déjà connu.
  const [pointsById, setPointsById] = useState<PointsById>({})
  const neededIds = [...new Set([
    ...myRoster.map(e => e.player_id),
    ...departRoster.map(e => e.player_id),
    ...currentRoster.map(e => e.player_id),
    ...myState.entries.map(e => e.playerId),
    ...otherState.entries.map(e => e.playerId),
  ])].sort((a, b) => a - b)
  const missingKey = neededIds.filter(id => !(id in pointsById)).join(',')
  useEffect(() => {
    if (!missingKey) return
    const ids = missingKey.split(',').map(Number)
    loadSeasonPointsAction(saisonId, ids)
      .then(res => setPointsById(prev => ({ ...prev, ...res.points })))
      .catch(() => {})
  }, [missingKey, saisonId])

  // Préremplissage depuis la fiche joueur : choisir le pooler une fois la liste chargée, puis
  // envoyer son joueur chez moi une fois son alignement chargé — une seule fois chacun.
  const [tradeStep, setTradeStep] = useState<'pick' | 'send' | 'done'>(preloadTrade ? 'pick' : 'done')
  useEffect(() => {
    if (tradeStep !== 'pick' || loading || !preloadTrade || otherPoolers.length === 0) return
    if (otherPoolers.some(p => p.id === preloadTrade.otherId)) {
      handlePickOther(preloadTrade.otherId)
      setTradeStep('send')
    } else {
      setTradeStep('done')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeStep, loading, otherPoolers])
  useEffect(() => {
    if (tradeStep !== 'send' || otherLoading || !preloadTrade || otherId !== preloadTrade.otherId) return
    const entry = otherState.entries.find(e => e.canSend && e.playerId === preloadTrade.playerId)
    if (entry) sendEntry(entry, otherState, myState, otherName)
    setTradeStep('done')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeStep, otherLoading, otherId, otherRoster])

  // Tous les poolers (soi-même compris) : sélecteur de l'admin et cibles de l'onglet Transaction.
  const allPoolers = [me, ...otherPoolers]
  const subjectName = allPoolers.find(p => p.id === subjectId)?.name ?? me.name

  const handlePickSubject = (id: string) => {
    myState.reset()
    setFictionalCaps(new Map())
    setActiveScenarioId(null); setSaveAsName(''); setScenarioMsg(null)
    if (otherId === id) handlePickOther('')
    setSubjectId(id)
  }

  const subjectPicker = isAdmin && (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="sim-subject" className="text-sm font-semibold text-gray-700">Simuler pour</label>
      <select
        id="sim-subject"
        value={subjectId}
        onChange={e => handlePickSubject(e.target.value)}
        disabled={loading}
        className="border rounded-lg px-2 py-1.5 text-sm focus:outline-none"
      >
        {allPoolers.map(p => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (moi)` : p.name}</option>)}
      </select>
      <span className="text-xs text-gray-400">Admin seulement</span>
    </div>
  )

  const seasonPicker = (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-gray-700">Salaires de la saison</span>
        <span className="inline-flex rounded-lg border overflow-hidden text-sm">
          {[false, true].map(isNext => (
            <button
              key={String(isNext)}
              onClick={() => setNextView(isNext)}
              aria-pressed={nextView === isNext}
              className={`px-3 py-1.5 font-medium ${isNext ? 'border-l' : ''} ${nextView === isNext ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              {isNext ? nextSeason : season}
            </button>
          ))}
        </span>
      </div>
      {nextView && (
        <p className="text-xs text-gray-500 mt-1.5">
          Contrats déjà signés pour {nextSeason} et {nextPoolCap !== null
            ? <>plafond projeté de {fmt(nextPoolCap)}</>
            : <>plafond de {season} (celui de {nextSeason} n&apos;est pas encore connu)</>}. Un joueur sans contrat compte 0 $,
          sauf si tu lui donnes un salaire fictif dans « Salaires à estimer ».
          Les joueurs sur LTIR y restent : change leur statut pour les compter. Les points sont ceux de {season}.
        </p>
      )}
    </div>
  )
  const shownCap = nextView ? nextPoolCap ?? poolCap : poolCap
  const shownOtherCap = nextView ? nextPoolCap ?? otherPoolCap : otherPoolCap
  const shownRecrue = nextView ? recruesForNext(myRecrue) : myRecrue
  const shownOtherRecrue = nextView ? recruesForNext(otherRecrue) : otherRecrue

  const activePoints = (ids: number[]) => ids.reduce((sum, id) => sum + (pointsById[id]?.points ?? 0), 0)
  const departActiveIds = departRoster.filter(e => e.player_type === 'actif').map(e => e.player_id)
  const simActiveIds = myState.entries.filter(e => !e.removedFlag && e.playerType === 'actif').map(e => e.playerId)
  const baseLabel = simFrom === 'current' ? 'Alignement actuel' : simFrom === 'depart' ? `Alignement au ${fmtDay(departDate)}` : 'Alignement vide'
  const currentActiveIds = currentRoster.filter(e => e.player_type === 'actif').map(e => e.player_id)
  const pointsReady = !missingKey
  const currentPts = activePoints(currentActiveIds)
  // Écart avec l'alignement actuel, affiché sous les totaux Départ et Simulé.
  const vsCurrent = (pts: number) => {
    const d = Math.round((pts - currentPts) * 10) / 10
    const cls = d > 0 ? 'text-green-700' : d < 0 ? 'text-red-600' : 'text-gray-500'
    return <p className={`text-xs ${cls}`}>{d > 0 ? '+' : d < 0 ? '−' : '±'}{fmtPts(Math.abs(d))} vs actuel</p>
  }
  const departPtsText = departErr ? DASH : departReady && pointsReady ? fmtPts(activePoints(departActiveIds)) : '…'

  const baseCard = (
    <div className="bg-white rounded-lg shadow p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-4">
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Alignement de départ</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={dateInput}
              min={seasonStart ?? undefined}
              max={new Date().toISOString().slice(0, 10)}
              onChange={e => setDateInput(e.target.value)}
              className="border rounded-lg px-2 py-1.5 text-sm focus:outline-none"
            />
            <button
              onClick={() => dateInput && handlePickDepartDate(dateInput)}
              disabled={loading || !dateInput || dateInput === departDate}
              className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40"
            >
              Charger
            </button>
          </div>
          <p className="text-xs text-gray-400 mt-1.5">
            L&apos;alignement de {subjectName} le matin du {fmtDay(departDate)}, avant les matchs.
            {seasonStart && departDate !== seasonStart && <> Début de la saison : {fmtDay(seasonStart)}.</>}
          </p>
        </div>
        <div>
          <label htmlFor="sim-from" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Alignement simulé à partir de</label>
          <select
            id="sim-from"
            value={simFrom}
            onChange={e => handlePickSimFrom(e.target.value as SimFrom)}
            disabled={loading}
            className="border rounded-lg px-2 py-2 sm:py-1.5 text-sm w-full sm:w-auto focus:outline-none"
          >
            <option value="depart">L&apos;alignement de départ</option>
            <option value="current">L&apos;alignement actuel</option>
            <option value="empty">Un alignement vide</option>
          </select>
        </div>
      </div>
      {!loading && !loadErr && (
        <div className="border-t pt-3">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Points depuis le début de la saison</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
            <div className="rounded-lg bg-gray-50 px-3 py-2">
              <p className="text-xs text-gray-500">Départ (au {fmtDay(departDate)})</p>
              <p className="text-lg font-bold text-gray-800">{departPtsText}</p>
              {departReady && pointsReady && !departErr && vsCurrent(activePoints(departActiveIds))}
            </div>
            <div className="rounded-lg bg-blue-50 px-3 py-2">
              <p className="text-xs text-blue-700">Alignement simulé</p>
              <p className="text-lg font-bold text-blue-900">{simReady && pointsReady ? fmtPts(activePoints(simActiveIds)) : '…'}</p>
              {simReady && pointsReady && vsCurrent(activePoints(simActiveIds))}
            </div>
            <div className="rounded-lg bg-amber-50 px-3 py-2">
              <p className="text-xs text-amber-800">Alignement actuel</p>
              <p className="text-lg font-bold text-amber-900">{pointsReady ? fmtPts(currentPts) : '…'}</p>
            </div>
          </div>
          {departErr && <p className="text-xs text-red-600 mt-2">{departErr}</p>}
          <p className="text-xs text-gray-500 mt-2">
            Points réels de {subjectName} au classement : <span className="font-semibold text-gray-700">{realPoints === null ? DASH : fmtPts(realPoints)}</span>
          </p>
          <p className="text-xs text-gray-400 mt-2">
            Tous les matchs de la saison de chaque joueur actif, comme s&apos;il avait été actif depuis le premier jour.
            Les réservistes, les joueurs sur LTIR et la banque de recrues ne comptent pas.
          </p>
        </div>
      )}
    </div>
  )

  const shownErr = loadErr ?? (simFrom === 'depart' ? departErr : null)
  if (shownErr) return <div className="space-y-4">{subjectPicker}{baseCard}<p className="text-red-600 text-sm">{shownErr}</p></div>
  if (!simReady) return <div className="space-y-4">{subjectPicker}{baseCard}<p className="text-gray-400 text-sm">Chargement...</p></div>

  const tabClass = (t: Tab) =>
    `text-sm font-semibold px-3 py-1.5 rounded-lg ${tab === t ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`

  // Carte des scénarios : la même sur téléphone et sur grand écran.
  const scenarioCard = (
      <div className="bg-white rounded-lg shadow p-4">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Scénarios sauvegardés</p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeScenarioId ?? ''}
            onChange={e => handleLoadScenario(e.target.value ? Number(e.target.value) : 0)}
            disabled={scenarioBusy}
            className="border rounded-lg px-2 py-2 sm:py-1.5 text-sm w-full sm:w-auto focus:outline-none"
          >
            <option value="">— Nouveau scénario —</option>
            {scenarios.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input
            value={saveAsName}
            onChange={e => setSaveAsName(e.target.value)}
            placeholder="Nom du scénario"
            className="border rounded-lg px-2 py-2 sm:py-1.5 text-sm w-full sm:w-48 focus:outline-none"
          />
          <button
            onClick={handleSaveScenario}
            disabled={scenarioBusy || !myState.touched && !activeScenarioId}
            className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40"
          >
            Sauvegarder
          </button>
          {activeScenarioId && (
            <button
              onClick={handleDeleteScenario}
              disabled={scenarioBusy}
              className="text-sm px-3 py-1.5 text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-40"
            >
              Supprimer
            </button>
          )}
        </div>
        {scenarioMsg && <p className="text-xs text-gray-500 mt-2">{scenarioMsg}</p>}
      </div>
  )

  return (
    <div className="space-y-6">
      <div>
        {/* Titre : bandeau de section du layout (SectionEyebrow, Navbar.tsx). */}
        <p className="text-sm text-gray-500 mt-1">
          Teste des ajouts/retraits sans rien changer pour de vrai — {subjectName}, saison {season}.
          Pour un vrai changement, utilise Gestion d&apos;effectifs.
        </p>
      </div>

      {subjectPicker}
      {isOtherSubject && (
        <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-lg px-4 py-2.5 text-sm">
          Simulation pour <strong>{subjectName}</strong>{' '}— rien n&apos;est enregistré, ni dans son alignement ni dans tes scénarios.
        </div>
      )}

      {seasonPicker}

      {/* Téléphone : version simplifiée (voir SimMobile.tsx), même état que la version complète. */}
      {tab === 'moi' && baseCard}

      <div className="md:hidden">
        <SimMobile poolCap={shownCap} nextSeason={nextView ? nextSeason : undefined} state={myState} recruePlayers={shownRecrue} saisonId={saisonId} forPoolerId={subjectId} />
        {!isOtherSubject && <div className="mt-4">{scenarioCard}</div>}
      </div>

      <div className="hidden md:block space-y-6">
      <div className="flex gap-2">
        <button onClick={() => setTab('moi')} className={tabClass('moi')}>{isOtherSubject ? `Alignement de ${subjectName}` : 'Mon alignement'}</button>
        <button onClick={() => setTab('transaction')} className={tabClass('transaction')}>Transaction</button>
      </div>

      {tab === 'moi' && (
        <>
          {!isOtherSubject && scenarioCard}

          <div className="bg-white rounded-lg shadow p-5">
            <p className="text-xs text-gray-400 mb-3">
              {isOtherSubject
                ? <>Ajoute ou retire librement pour tester — rien n&apos;affecte le vrai alignement de {subjectName}, jamais soumis d&apos;ici.</>
                : <>Ajoute ou retire librement pour tester — rien n&apos;affecte ton vrai alignement, jamais soumis d&apos;ici.</>}
            </p>
            {/* Colonne "Alignement actuel" en lecture seule à gauche (David, 2026-09-21) — pour
                comparer sans se souvenir de l'état de départ derrière les lignes biffées. */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <CurrentRosterColumn roster={nextView ? rosterForNext(myRoster) : myRoster} title={baseLabel} points={pointsById} nextView={nextView} />
              <SimPanel title="Alignement simulé" poolCap={shownCap} nextSeason={nextView ? nextSeason : undefined} state={myState} recruePlayers={shownRecrue} teams={teams} saisonId={saisonId} forPoolerId={subjectId} points={pointsById} />
            </div>
          </div>

        </>
      )}

      {tab === 'transaction' && (
        <div className="bg-white rounded-lg shadow p-5">
          <p className="text-xs text-gray-400 mb-3">
            Choisis un pooler pour simuler une transaction — retire/ajoute des deux côtés, ou envoie un de tes
            joueurs directement chez lui (→) et vice-versa. Purement en aperçu, jamais soumis pour de vrai.
          </p>
          <select
            value={otherId}
            onChange={e => handlePickOther(e.target.value)}
            className="border rounded-lg px-2 py-1.5 text-sm mb-4 focus:outline-none"
          >
            <option value="">— Choisir un pooler —</option>
            {allPoolers.filter(p => p.id !== subjectId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>

          {!otherId && <p className="text-sm text-gray-400">Choisis un pooler ci-dessus pour commencer.</p>}
          {otherId && otherLoading && <p className="text-sm text-gray-400">Chargement...</p>}
          {otherId && !otherLoading && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <SimPanel
                title={subjectName} poolCap={shownCap} nextSeason={nextView ? nextSeason : undefined} state={myState} recruePlayers={shownRecrue} teams={teams} saisonId={saisonId}
                forPoolerId={subjectId} points={pointsById}
                onSend={e => sendEntry(e, myState, otherState, subjectName)}
                sendLabel={`Envoyer à ${otherName}`}
              />
              <SimPanel
                title={otherName} poolCap={shownOtherCap} nextSeason={nextView ? nextSeason : undefined} state={otherState} recruePlayers={shownOtherRecrue} teams={teams} saisonId={saisonId}
                forPoolerId={subjectId} points={pointsById}
                onSend={e => sendEntry(e, otherState, myState, otherName)}
                sendLabel={`Envoyer à ${subjectName}`}
              />
            </div>
          )}
        </div>
      )}
      </div>

      {/* Listes privées (David, 2026-09-27) — « Simuler » ajoute un agent libre de la liste à
          l'alignement simulé, même chemin que le lien "Analyser" du ballotage. Hors des deux blocs
          ci-dessus pour ne monter le panneau qu'une fois (téléphone et grand écran). */}
      {tab === 'moi' && (
        <WatchlistPanel kinds={['joueurs', 'recrues']} defaultOpen={false} onSimulate={handleSimulateFromList} />
      )}
    </div>
  )
}
