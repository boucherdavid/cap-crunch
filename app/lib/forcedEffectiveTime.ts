// Date (et heure) d'effet forcée par l'admin (David, 2026-12-19) — Gestion d'effectifs et onglet
// Corrections. Sans heure, un mouvement prend effet à 8 h (heure de l'Est), avant tous les matchs.
// Mais si un autre mouvement d'un joueur du lot a déjà eu lieu plus tard ce même jour (ex. : ajout
// au ballotage à 16 h 09, puis activation en après-midi), 8 h le placerait avant lui : le lot est
// alors placé une seconde après le dernier de ces mouvements. Avec une heure, l'admin décide.
import { localMidnightUTC } from '@/lib/dateRanges'

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

/** Instant UTC (ISO) d'une date et d'une heure « HH:MM » à l'heure de l'Est. */
export function etDateTimeToIso(date: string, time: string): string {
  const [h, m] = time.split(':').map(Number)
  return new Date(localMidnightUTC(date).getTime() + (h * 60 + m) * 60_000).toISOString()
}

/** Début (8 h, heure de l'Est) et fin (minuit suivant) de la journée d'une date forcée. */
export function forcedDayBounds(date: string): { start: string; end: string } {
  const next = new Date(`${date}T12:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  return { start: `${date}T12:00:00Z`, end: localMidnightUTC(next.toISOString().slice(0, 10)).toISOString() }
}

/**
 * Moment d'effet d'une date sans heure : 8 h, sauf si `sameDayMoves` (instants ISO des autres
 * mouvements des joueurs du lot) en contient un plus tard ce jour-là → une seconde après le
 * dernier. Retourne aussi ce mouvement, pour l'avertissement.
 */
export function placeAfterSameDayMoves(date: string, sameDayMoves: string[]): { ts: string; after: string | null } {
  const { start, end } = forcedDayBounds(date)
  const later = sameDayMoves
    .filter(t => Date.parse(t) >= Date.parse(start) && Date.parse(t) < Date.parse(end))
    .sort((a, b) => Date.parse(a) - Date.parse(b))
  const last = later[later.length - 1]
  if (!last) return { ts: start, after: null }
  return { ts: new Date(Date.parse(last) + 1000).toISOString(), after: last }
}

export function fmtEtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('fr-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit' })
    .replace(':', ' h ')
}

/**
 * Heure forcée qui tombe pile sur un autre mouvement d'un joueur du lot (David, 2026-12-19) : deux
 * mouvements au même instant n'ont pas d'ordre dans le classement. Décale d'une seconde au besoin.
 */
export function avoidSameInstant(ts: string, otherMoves: string[]): string {
  const taken = new Set(otherMoves.map(t => Date.parse(t)))
  let ms = Date.parse(ts)
  while (taken.has(ms)) ms += 1000
  return new Date(ms).toISOString()
}
