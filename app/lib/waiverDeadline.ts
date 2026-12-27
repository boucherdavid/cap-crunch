// Date limite pour compléter un ballotage remporté (David, 2026-12-27) : 23 h 59, heure de l'Est,
// le deuxième jour après l'attribution — attribué lundi à 16 h 09 → jusqu'à mercredi 23 h 59.
// Remplace l'ancien délai roulant de 48 h, dont l'heure exacte (16 h 09, 15 h 32…) prêtait à
// confusion. Même principe que la fenêtre de réclamation (computeWaiverWindow, lib/waiverClaims.ts).
import { localMidnightUTC } from '@/lib/dateRanges'

export const WAIVER_COMPLETION_DAYS = 2

function etDay(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
}

function plusDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Minuit (heure de l'Est) qui suit le dernier jour permis : à partir de cet instant, le gagnant
 * ne peut plus compléter ni renoncer, l'admin décide. */
export function waiverCompletionExpiresAt(awardedAt: string | Date): Date {
  const deadlineDay = plusDays(etDay(new Date(awardedAt)), WAIVER_COMPLETION_DAYS)
  return localMidnightUTC(plusDays(deadlineDay, 1))
}
