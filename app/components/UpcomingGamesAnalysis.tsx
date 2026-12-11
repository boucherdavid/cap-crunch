'use client'

import { useMemo, useState } from 'react'
import TeamBadge from '@/components/TeamBadge'
import { addDays, type DaySchedule, type Game, type OrgPlayer } from '@/lib/nhlWeeklySchedule'
import { getPlayerBucket, type Bucket } from '@/lib/rosterLimits'
import { reactivationUnlockDay } from '@/lib/reactivationDelay'

const TYPE_BADGE: Record<string, string> = {
  reserviste: 'RÉS',
  recrue: 'REC',
}

const TYPE_LABEL: Record<string, string> = {
  actif: 'Actifs',
  reserviste: 'Réservistes',
  recrue: 'Recrues',
}

const POSITION_LABEL: Record<Bucket, string> = {
  forward: 'Attaquants',
  defense: 'Défenseurs',
  goalie: 'Gardiens',
}

const HORIZON_OPTIONS = [2, 3, 4, 5, 6, 7]

// Initiale du jour de la semaine (0 = dimanche), pour les cases de jours de match.
const DAY_INITIAL = ['D', 'L', 'M', 'M', 'J', 'V', 'S']

function weekdayIndex(isoDate: string): number {
  return new Date(isoDate + 'T12:00:00Z').getUTCDay()
}

function fmtDayLong(isoDate: string) {
  try {
    return new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
    }).format(new Date(isoDate + 'T12:00:00Z'))
  } catch { return isoDate }
}

function fmtTimeET(iso: string) {
  try {
    const [h, m] = new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(iso)).split(/[: h]+/)
    return `${Number(h)} h ${m}`
  } catch { return '' }
}

// Même règle que computeBatchEffectiveDate (lib/gameDayLock.ts) : un match commencé = état LNH
// commencé, ou heure prévue passée si l'état est inconnu.
const STARTED_STATES = new Set(['LIVE', 'CRIT', 'FINAL', 'OFF'])
const NOT_STARTED_STATES = new Set(['FUT', 'PRE'])
function isStarted(g: Game, nowMs: number): boolean {
  if (STARTED_STATES.has(g.gameState)) return true
  if (NOT_STARTED_STATES.has(g.gameState)) return false
  return !!g.startTimeUTC && new Date(g.startTimeUTC).getTime() <= nowMs
}

function fmtDay(isoDate: string) {
  return new Date(isoDate + 'T12:00:00Z').toLocaleDateString('fr-CA', { timeZone: 'UTC', day: 'numeric', month: 'short' })
}

function plural(n: number, word: string) {
  return `${n} ${word}${n > 1 ? 's' : ''}`
}

// Effet d'un changement fait maintenant (David, 2026-12-11) : un actif désactivé rate ses matchs
// jusqu'à la fin du délai de réactivation ; un réserviste ou une recrue activé joue à partir du
// jour d'effet, ou de la fin de son propre délai s'il a été désactivé récemment. Exceptions au
// délai (annulation le jour même, échange un pour un, ballotage) non montrées.
type ChangeImpact = { blockedFrom: string; blockedUntil: string; text: string; kind: 'deactivate' | 'activate' }

function changeImpact(
  p: OrgPlayer, teamGames: Record<string, Game> | undefined, horizonDays: string[],
  today: string, nowMs: number, delai: number,
): ChangeImpact | null {
  const todayGame = teamGames?.[today]
  const effective = todayGame && isStarted(todayGame, nowMs) ? addDays(today, 1) : today
  const gamesBetween = (from: string, until: string | null) =>
    horizonDays.filter(d => d >= from && (until === null || d < until) && teamGames?.[d]).length

  if (p.playerType === 'actif') {
    if (delai <= 0) return null
    const unlock = addDays(effective, delai)
    const missed = gamesBetween(effective, unlock)
    return {
      kind: 'deactivate', blockedFrom: effective, blockedUntil: unlock,
      text: `Si désactivé : rate ${plural(missed, 'match')}, activable le ${fmtDay(unlock)}`,
    }
  }
  const unlock = p.lastDeactivatedAt && delai > 0 ? reactivationUnlockDay(p.lastDeactivatedAt, delai) : null
  const locked = unlock !== null && unlock > effective
  const start = locked ? unlock : effective
  const plays = gamesBetween(start, null)
  return {
    kind: 'activate', blockedFrom: today, blockedUntil: locked ? unlock : today,
    text: locked
      ? `Activable le ${fmtDay(unlock)} : jouerait ${plural(plays, 'match')}`
      : `Si activé : joue ${plural(plays, 'match')}`,
  }
}

function gameTitle(day: string, teamCode: string, game: Game | undefined): string {
  if (!game) return `${fmtDayLong(day)} — pas de match`
  const opp = game.homeAbbrev === teamCode ? `vs ${game.awayAbbrev}` : `@ ${game.homeAbbrev}`
  const time = fmtTimeET(game.startTimeUTC)
  return `${fmtDayLong(day)} — ${opp}${time ? `, ${time}` : ''}`
}

function fmtShortDate(isoDate: string) {
  try {
    return new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'America/Toronto',
      day: 'numeric', month: 'short',
    }).format(new Date(isoDate + 'T12:00:00'))
  } catch { return isoDate }
}

/** Combien de matchs pour les joueurs d'un alignement dans les prochains jours — ex-onglet
 * "Analyse" de /calendrier, déplacé ici le 2026-09-23 (David) : c'est une analyse propre à un
 * alignement, pas au calendrier LNH général. Fonctionne pour n'importe quel pooler affiché,
 * pas seulement l'utilisateur connecté. */
export default function UpcomingGamesAnalysis({
  allOrgPlayers,
  schedule7,
  today,
  nowMs,
  delaiReactivationJours,
}: {
  allOrgPlayers: OrgPlayer[]
  schedule7: DaySchedule[]
  today: string
  nowMs: number
  delaiReactivationJours: number
}) {
  const [horizon, setHorizon] = useState(7)
  // « Tous » = actifs + réservistes ; les recrues de banque restent dans leur propre filtre
  // (David, 2026-10-17).
  const [typeFilter, setTypeFilter] = useState<'all' | 'actif' | 'reserviste' | 'recrue'>('all')
  const [positionFilter, setPositionFilter] = useState<'all' | Bucket>('all')

  const endDate = addDays(today, horizon - 1)

  const gamesPerTeam = useMemo(() => {
    const limitStr = addDays(today, horizon)
    const counts: Record<string, number> = {}
    for (const day of schedule7) {
      if (day.date >= today && day.date < limitStr) {
        for (const g of day.games) {
          counts[g.awayAbbrev] = (counts[g.awayAbbrev] ?? 0) + 1
          counts[g.homeAbbrev] = (counts[g.homeAbbrev] ?? 0) + 1
        }
      }
    }
    return counts
  }, [schedule7, horizon, today])

  // Jours de l'horizon et match de chaque équipe par jour (David, 2026-12-11) : voir si les
  // matchs d'un joueur sont groupés au début ou étalés sur l'horizon. Même horaire déjà chargé.
  const horizonDays = useMemo(
    () => Array.from({ length: horizon }, (_, i) => addDays(today, i)),
    [today, horizon],
  )
  const gameByTeamDay = useMemo(() => {
    const map: Record<string, Record<string, Game>> = {}
    for (const day of schedule7) {
      for (const g of day.games) {
        for (const team of [g.awayAbbrev, g.homeAbbrev]) {
          if (!map[team]) map[team] = {}
          map[team][day.date] = g
        }
      }
    }
    return map
  }, [schedule7])

  const players = useMemo(() => {
    return allOrgPlayers
      .filter(p => typeFilter === 'all'
        ? p.playerType === 'actif' || p.playerType === 'reserviste'
        : p.playerType === typeFilter)
      .filter(p => positionFilter === 'all' || getPlayerBucket(p.position) === positionFilter)
      .map(p => ({
        ...p,
        games: gamesPerTeam[p.teamCode] ?? 0,
        impact: changeImpact(p, gameByTeamDay[p.teamCode], horizonDays, today, nowMs, delaiReactivationJours),
      }))
      .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name))
  }, [allOrgPlayers, gamesPerTeam, typeFilter, positionFilter, gameByTeamDay, horizonDays, today, nowMs, delaiReactivationJours])

  const btnClass = (active: boolean) =>
    `px-3 py-1.5 text-sm font-medium rounded border transition-colors ${
      active
        ? 'bg-blue-600 text-white border-blue-600'
        : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
    }`

  if (allOrgPlayers.length === 0) {
    return (
      <div className="text-center py-12 text-gray-400 text-sm">
        Aucun joueur actif, réserviste ou recrue dans cet alignement.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Horizon selector */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-gray-600 font-medium">Horizon :</span>
        <div className="flex gap-1">
          {HORIZON_OPTIONS.map(h => (
            <button key={h} onClick={() => setHorizon(h)} className={btnClass(horizon === h)}>
              {h}J
            </button>
          ))}
        </div>
        <span className="text-xs text-gray-400 capitalize">
          {fmtShortDate(today)} – {fmtShortDate(endDate)}
        </span>
      </div>

      {/* Type filter */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'actif', 'reserviste', 'recrue'] as const).map(t => (
          <button key={t} onClick={() => setTypeFilter(t)} className={btnClass(typeFilter === t)}>
            {t === 'all' ? 'Tous' : TYPE_LABEL[t]}
          </button>
        ))}
      </div>

      {/* Position filter */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'forward', 'defense', 'goalie'] as const).map(pos => (
          <button key={pos} onClick={() => setPositionFilter(pos)} className={btnClass(positionFilter === pos)}>
            {pos === 'all' ? 'Toutes les positions' : POSITION_LABEL[pos]}
          </button>
        ))}
      </div>

      {players.length === 0 && (
        <div className="text-center py-8 text-gray-400 text-sm">
          Aucun joueur ne correspond à ces filtres.
        </div>
      )}

      {/* Player grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {players.map(p => (
          <div key={p.name}
            className={`flex items-center gap-2 bg-white rounded-lg border px-3 py-2.5 ${
              p.games === 0 ? 'border-gray-200 opacity-60' : 'border-gray-200'
            }`}>
            <TeamBadge code={p.teamCode} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-gray-800 truncate">{p.name.split(', ')[0]}</div>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-xs text-gray-400">{p.position}</span>
                {TYPE_BADGE[p.playerType] && (
                  <span className="text-xs bg-gray-100 text-gray-500 rounded px-1">
                    {TYPE_BADGE[p.playerType]}
                  </span>
                )}
              </div>
              <div className="flex gap-0.5 mt-1" aria-label="Jours de match">
                {horizonDays.map(day => {
                  const game = gameByTeamDay[p.teamCode]?.[day]
                  const blocked = !!p.impact && day >= p.impact.blockedFrom && day < p.impact.blockedUntil
                  const deactBlocked = blocked && p.impact?.kind === 'deactivate'
                  const actBlocked = blocked && p.impact?.kind === 'activate'
                  const title = gameTitle(day, p.teamCode, game)
                    + (deactBlocked ? ' (raté si désactivé aujourd’hui)' : actBlocked ? ' (pas encore activable)' : '')
                  return (
                    <span
                      key={day}
                      title={title}
                      aria-label={title}
                      className={`w-4 h-4 rounded-sm text-[9px] leading-4 text-center font-semibold cursor-help ${
                        actBlocked
                          ? `line-through ${game ? 'bg-blue-200 text-blue-800' : 'bg-gray-100 text-gray-300'}`
                          : game ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-400'
                      } ${deactBlocked ? 'ring-2 ring-inset ring-red-500' : ''}`}
                    >
                      {DAY_INITIAL[weekdayIndex(day)]}
                    </span>
                  )
                })}
              </div>
              {p.impact && (
                <div className={`text-[10px] leading-tight mt-1 ${p.impact.kind === 'deactivate' ? 'text-red-600' : 'text-emerald-700'}`}>
                  {p.impact.text}
                </div>
              )}
            </div>
            <div className={`text-xl font-bold tabular-nums leading-none ${
              p.games >= 5 ? 'text-green-600' :
              p.games >= 3 ? 'text-blue-600' :
              p.games >= 1 ? 'text-gray-600' :
              'text-gray-300'
            }`}>
              {p.games}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
