// Simulateur de barème (David, 2026-12-22 — docs/nouveau_bareme_pointage.md) : le classement actuel
// du pool, calculé avec le pointage en vigueur et avec des points de plus pour les tirs bloqués et
// les mises au jeu, côte à côte. Staging seulement (onglet masqué en prod) : rien n'est écrit, le
// classement officiel et scoring_config ne changent pas. Données : colonnes blocked_shots,
// faceoff_wins, faceoff_losses de player_game_logs, remplies par python_script/import_game_extras.py.
import { createAdminClient } from '@/lib/supabase/admin'
import { buildStandings, type ScoringSimulation } from '@/lib/standings'

export const DEFAULT_SIMULATION: ScoringSimulation = {
  blockedShotD: 0.25,
  blockedShotF: 0.25,
  faceoffNetF: 0.1,
  faceoffWinF: 0,
}

export function parseSimulation(sp: Record<string, string | undefined>): ScoringSimulation {
  const num = (v: string | undefined, d: number) => {
    const n = v === undefined || v === '' ? NaN : Number(v.replace(',', '.'))
    return Number.isFinite(n) && n >= 0 && n <= 10 ? n : d
  }
  return {
    blockedShotD: num(sp.bd, DEFAULT_SIMULATION.blockedShotD),
    blockedShotF: num(sp.bf, DEFAULT_SIMULATION.blockedShotF),
    faceoffNetF: num(sp.fn, DEFAULT_SIMULATION.faceoffNetF),
    faceoffWinF: num(sp.fw, DEFAULT_SIMULATION.faceoffWinF),
  }
}

const fmt = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 2 })
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n))

function bucketOf(position: string): 'G' | 'D' | 'F' {
  const p = (position ?? '').toUpperCase()
  return p.includes('G') ? 'G' : p.includes('D') ? 'D' : 'F'
}

export default async function BaremeComparison({ sim }: { sim: ScoringSimulation }) {
  const db = createAdminClient()
  const { data: season } = await db.from('pool_seasons')
    .select('id, season').eq('is_active', true).eq('is_playoff', false).maybeSingle()
  if (!season) return <p className="text-sm text-gray-500">Aucune saison régulière active.</p>

  let standings
  try {
    standings = await buildStandings(db, season.id, undefined, sim)
  } catch (e) {
    return (
      <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded px-4 py-3">
        Lecture impossible ({e instanceof Error ? e.message : 'erreur'}). As-tu roulé la migration
        {' '}<code>game_logs_bareme_extras.sql</code> sur cette base ?
      </p>
    )
  }

  const rows = standings.map(s => {
    const extra = s.players.reduce((t, p) => t + (p.extraPoints ?? 0), 0)
    const blocked = s.players.reduce((t, p) => {
      const b = bucketOf(p.position)
      return t + (b === 'G' ? 0 : (p.blockedShots ?? 0) * (b === 'D' ? sim.blockedShotD : sim.blockedShotF))
    }, 0)
    return { id: s.poolerId, name: s.poolerName, base: s.totalPoints - extra, sim: s.totalPoints, extra, blocked, faceoff: extra - blocked }
  })
  const baseRank = new Map([...rows].sort((a, b) => b.base - a.base).map((r, i) => [r.id, i + 1]))
  const simSorted = [...rows].sort((a, b) => b.sim - a.sim)

  const players = standings.flatMap(s => s.players
    .filter(p => bucketOf(p.position) !== 'G' && p.gamesPlayed > 0)
    .map(p => ({ ...p, pooler: s.poolerName })))
  const hasData = players.some(p => (p.blockedShots ?? 0) > 0 || (p.faceoffWins ?? 0) > 0)
  const top = [...players].sort((a, b) => (b.extraPoints ?? 0) - (a.extraPoints ?? 0))
  const gainers = top.slice(0, 15)
  const losers = top.slice(-10).reverse()

  const field = (name: string, label: string, value: number) => (
    <label className="flex flex-col gap-1 text-xs text-gray-600">
      {label}
      <input name={name} type="number" step="0.01" min="0" max="10" defaultValue={value}
        className="border rounded px-2 py-1.5 text-sm w-28" />
    </label>
  )

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-lg shadow p-5 space-y-3">
        <h2 className="text-lg font-semibold text-gray-800">Simulateur de barème</h2>
        <p className="text-sm text-gray-600 max-w-3xl">
          Classement {season.season}{' '}avec le pointage actuel et avec des points de plus pour les tirs bloqués et les
          mises au jeu (proposition du 8 déc.). Mêmes alignements et mêmes périodes actives que le vrai classement.
          Rien n&apos;est enregistré : le classement officiel ne change pas.
        </p>
        <form method="get" className="flex flex-wrap items-end gap-4">
          <input type="hidden" name="tab" value="bareme" />
          {field('bd', 'Tir bloqué — défenseur', sim.blockedShotD)}
          {field('bf', 'Tir bloqué — attaquant', sim.blockedShotF)}
          {field('fn', 'Mise au jeu nette — attaquant', sim.faceoffNetF)}
          {field('fw', 'Mise au jeu gagnée — attaquant', sim.faceoffWinF)}
          <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-700">
            Recalculer
          </button>
          <a href="/admin/donnees?tab=bareme" className="text-xs text-gray-500 underline pb-2">Barème proposé</a>
        </form>
        <p className="text-xs text-gray-400">
          Mise au jeu nette = gagnées − perdues. La variante simple du document : 0 à « nette » et 0,02 à « gagnée ».
          Les gardiens ne changent pas.
        </p>
        {!hasData && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-3">
            Aucun tir bloqué ni mise au jeu en base pour cette saison : lance d&apos;abord
            {' '}<code>python import_game_extras.py --apply</code> (avec <code>.env.staging</code>).
          </p>
        )}
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500">
            <tr>
              <th className="px-3 py-2 text-left">Rang simulé</th>
              <th className="px-3 py-2 text-left">Pooler</th>
              <th className="px-3 py-2 text-right">Points actuels</th>
              <th className="px-3 py-2 text-right">Rang actuel</th>
              <th className="px-3 py-2 text-right">Tirs bloqués</th>
              <th className="px-3 py-2 text-right">Mises au jeu</th>
              <th className="px-3 py-2 text-right">Points simulés</th>
              <th className="px-3 py-2 text-right">Écart de rang</th>
            </tr>
          </thead>
          <tbody>
            {simSorted.map((r, i) => {
              const before = baseRank.get(r.id) ?? 0
              const move = before - (i + 1)
              return (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2 font-semibold">{i + 1}</td>
                  <td className="px-3 py-2">{r.name}</td>
                  <td className="px-3 py-2 text-right">{fmt(r.base)}</td>
                  <td className="px-3 py-2 text-right text-gray-500">{before}</td>
                  <td className="px-3 py-2 text-right text-gray-600">{signed(r.blocked)}</td>
                  <td className="px-3 py-2 text-right text-gray-600">{signed(r.faceoff)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(r.sim)}</td>
                  <td className={`px-3 py-2 text-right ${move > 0 ? 'text-green-700' : move < 0 ? 'text-red-700' : 'text-gray-400'}`}>
                    {move > 0 ? `▲ ${move}` : move < 0 ? `▼ ${-move}` : '='}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {hasData && (
        <div className="grid gap-6 xl:grid-cols-2">
          {[{ title: 'Joueurs qui rapportent le plus de points de plus', list: gainers },
            { title: 'Joueurs qui rapportent le moins (ou en perdent)', list: losers }].map(({ title, list }) => (
            <div key={title} className="bg-white rounded-lg shadow overflow-x-auto">
              <h3 className="px-4 pt-4 text-sm font-semibold text-gray-700">{title}</h3>
              <p className="px-4 text-xs text-gray-400">Pendant leurs périodes actives seulement.</p>
              <table className="min-w-full text-sm mt-2">
                <thead className="bg-gray-50 text-xs text-gray-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Joueur</th>
                    <th className="px-3 py-2 text-left">Pooler</th>
                    <th className="px-3 py-2 text-right">PJ</th>
                    <th className="px-3 py-2 text-right">Pts</th>
                    <th className="px-3 py-2 text-right">TB</th>
                    <th className="px-3 py-2 text-right">MAJ nettes</th>
                    <th className="px-3 py-2 text-right">De plus</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(p => (
                    <tr key={`${p.pooler}-${p.nhlId}-${p.lastName}`} className="border-t">
                      <td className="px-3 py-2 whitespace-nowrap">
                        {p.lastName}, {p.firstName} <span className="text-xs text-gray-400">{p.position}</span>
                      </td>
                      <td className="px-3 py-2 text-gray-600">{p.pooler}</td>
                      <td className="px-3 py-2 text-right">{p.gamesPlayed}</td>
                      <td className="px-3 py-2 text-right">{fmt(p.poolPoints - (p.extraPoints ?? 0))}</td>
                      <td className="px-3 py-2 text-right">{p.blockedShots ?? 0}</td>
                      <td className="px-3 py-2 text-right">
                        {bucketOf(p.position) === 'F' ? signed((p.faceoffWins ?? 0) - (p.faceoffLosses ?? 0)) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{signed(p.extraPoints ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
