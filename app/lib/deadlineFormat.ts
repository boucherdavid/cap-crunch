// Affichage d'une date limite « minuit qui suit le dernier jour » (David, 2026-12-27) : une minute
// plus tôt, en heure de l'Est → « mercredi 30 décembre à 23 h 59 ». Pur, utilisable côté client.
export function formatEndOfDayDeadline(expiresAt: string | Date): string {
  const d = new Date(new Date(expiresAt).getTime() - 60_000)
  // « 1er janvier », jamais « 1 janvier ».
  const day = d.toLocaleDateString('fr-CA', { timeZone: 'America/Toronto', weekday: 'long', day: 'numeric', month: 'long' })
    .replace(/(^|\s)1(\s)/, '$11er$2')
  const parts = new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d)
  const hh = parts.find(p => p.type === 'hour')?.value ?? '23'
  const mm = parts.find(p => p.type === 'minute')?.value ?? '59'
  return `${day} à ${hh} h ${mm}`
}

/** Heures entières restantes avant `expiresAt` (0 si dépassé). */
export function hoursLeft(expiresAt: string | Date, now: number = Date.now()): number {
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 3_600_000))
}
