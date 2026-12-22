// Module pur (aucune dépendance serveur) : utilisable par les composants client.
/**
 * Barème simulé (David, 2026-12-22 — docs/nouveau_bareme_pointage.md) : points de plus par
 * statistique, s'ajoutant au pointage du pool, avec une pondération pour les défenseurs et une pour
 * les attaquants (gardiens inchangés). Seulement pour la page de comparaison de staging
 * (/admin/donnees?tab=bareme) : le classement officiel ne passe jamais ce paramètre, et les colonnes
 * lues ici (blocked_shots, faceoff_wins, faceoff_losses, hits, shots) n'existent qu'en staging.
 */
export type SimWeights = {
  goal: number        // bonus par but, en plus du point
  blockedShot: number
  hit: number         // mise en échec
  shot: number        // tir au but
  faceoffNet: number  // mise au jeu nette (gagnées − perdues)
  faceoffNetPos: number  // mise au jeu nette, seulement si positive (jamais de pénalité)
  faceoffWin: number  // mise au jeu gagnée (variante simple)
}
export type ScoringSimulation = { D: SimWeights; F: SimWeights }

export type SimStats = { goals: number; blockedShots: number; hits: number; shots: number; faceoffWins: number; faceoffLosses: number }

/** Points de plus d'un bloc de stats, par statistique (pour la ventilation de la page). */
export function simulatedBreakdown(position: string, st: SimStats, sim: ScoringSimulation): Record<keyof SimWeights, number> {
  const p = (position ?? '').toUpperCase()
  const zero = { goal: 0, blockedShot: 0, hit: 0, shot: 0, faceoffNet: 0, faceoffNetPos: 0, faceoffWin: 0 }
  if (p.includes('G')) return zero
  const w = p.includes('D') ? sim.D : sim.F
  return {
    goal: st.goals * w.goal,
    blockedShot: st.blockedShots * w.blockedShot,
    hit: st.hits * w.hit,
    shot: st.shots * w.shot,
    faceoffNet: (st.faceoffWins - st.faceoffLosses) * w.faceoffNet,
    faceoffNetPos: Math.max(0, st.faceoffWins - st.faceoffLosses) * w.faceoffNetPos,
    faceoffWin: st.faceoffWins * w.faceoffWin,
  }
}

