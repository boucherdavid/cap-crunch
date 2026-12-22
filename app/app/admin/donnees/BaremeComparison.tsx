// Simulateur de barème (David, 2026-12-22 — docs/nouveau_bareme_pointage.md) : le classement actuel
// du pool, calculé avec le pointage en vigueur et avec des points de plus par statistique (bonus par
// but, tirs bloqués, mises en échec, tirs au but, mises au jeu), côte à côte. Staging seulement
// (onglet masqué en prod) : rien n'est écrit, le classement officiel et scoring_config ne changent
// pas. Données : colonnes de player_game_logs remplies par python_script/import_game_extras.py.
import { createAdminClient } from '@/lib/supabase/admin'
import { buildStandings, simulatedBreakdown, type ScoringSimulation, type SimWeights } from '@/lib/standings'
import { loadLeagueSkaters } from './leagueSkaters'
import LeagueSkatersTable from './LeagueSkatersTable'

const STATS: { key: keyof SimWeights; label: string; param: string; defaultD: number; defaultF: number }[] = [
  { key: 'goal',        label: 'But (bonus, en plus du point)', param: 'goal', defaultD: 0,    defaultF: 0 },
  { key: 'blockedShot', label: 'Tir bloqué',                     param: 'bs',   defaultD: 0.25, defaultF: 0.25 },
  { key: 'hit',         label: 'Mise en échec',                  param: 'hit',  defaultD: 0,    defaultF: 0 },
  { key: 'shot',        label: 'Tir au but',                     param: 'sog',  defaultD: 0,    defaultF: 0 },
  { key: 'faceoffNet',  label: 'Mise au jeu nette (gagnées − perdues)', param: 'fon', defaultD: 0, defaultF: 0.1 },
  { key: 'faceoffNetPos', label: 'Mise au jeu nette, seulement si positive', param: 'fonp', defaultD: 0, defaultF: 0 },
  { key: 'faceoffWin',  label: 'Mise au jeu gagnée',             param: 'fow',  defaultD: 0,    defaultF: 0 },
]

// Recommandé le 22 déc. après analyse des données 2026-27 : TB 0,3 (D) / 0,15 (A), mise au jeu
// nette seulement si positive 0,1 (A) — plus de pénalité pour les centres faibles aux mises au jeu.
const RECOMMENDED_HREF = '/admin/donnees?tab=bareme&d_bs=0.3&f_bs=0.15&f_fon=0&f_fonp=0.1'

export function parseSimulation(sp: Record<string, string | undefined>): ScoringSimulation {
  const num = (v: string | undefined, d: number) => {
    const n = v === undefined || v === '' ? NaN : Number(v.replace(',', '.'))
    return Number.isFinite(n) && n >= -10 && n <= 10 ? n : d
  }
  const D = {} as SimWeights
  const F = {} as SimWeights
  for (const s of STATS) {
    D[s.key] = num(sp[`d_${s.param}`], s.defaultD)
    F[s.key] = num(sp[`f_${s.param}`], s.defaultF)
  }
  return { D, F }
}

const fmt = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 2 })
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n))
const isGoalie = (position: string) => (position ?? '').toUpperCase().includes('G')
const isDefense = (position: string) => !isGoalie(position) && (position ?? '').toUpperCase().includes('D')

export default async function BaremeComparison({ sim }: { sim: ScoringSimulation }) {
  const db = createAdminClient()
  const { data: season } = await db.from('pool_seasons')
    .select('id, season').eq('is_active', true).eq('is_playoff', false).maybeSingle()
  if (!season) return <p className="text-sm text-gray-500">Aucune saison régulière active.</p>

  let standings
  let skaters
  let goalPts = 1
  let assistPts = 1
  try {
    const [st, sk, { data: scoring }] = await Promise.all([
      buildStandings(db, season.id, undefined, sim),
      loadLeagueSkaters(season.id, season.season),
      db.from('scoring_config').select('stat_key, points').in('stat_key', ['goal', 'assist']),
    ])
    standings = st
    skaters = sk
    for (const r of scoring ?? []) {
      if (r.stat_key === 'goal') goalPts = Number(r.points)
      if (r.stat_key === 'assist') assistPts = Number(r.points)
    }
  } catch (e) {
    return (
      <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded px-4 py-3">
        Lecture impossible ({e instanceof Error ? e.message : 'erreur'}). As-tu roulé les migrations
        {' '}<code>game_logs_bareme_extras.sql</code> et <code>game_logs_bareme_extras_2.sql</code> sur cette base ?
      </p>
    )
  }

  // Statistiques qui rapportent quelque chose dans ce barème (colonnes affichées).
  const activeStats = STATS.filter(s => sim.D[s.key] !== 0 || sim.F[s.key] !== 0)

  const rows = standings.map(s => {
    const byStat: Record<string, number> = {}
    for (const st of activeStats) byStat[st.key] = 0
    let extra = 0
    for (const p of s.players) {
      if (!p.simStats) continue
      const b = simulatedBreakdown(p.position, p.simStats, sim)
      for (const st of activeStats) byStat[st.key] += b[st.key]
      extra += p.extraPoints ?? 0
    }
    return { id: s.poolerId, name: s.poolerName, base: s.totalPoints - extra, sim: s.totalPoints, byStat }
  })
  const baseRank = new Map([...rows].sort((a, b) => b.base - a.base).map((r, i) => [r.id, i + 1]))
  const simSorted = [...rows].sort((a, b) => b.sim - a.sim)

  const players = standings.flatMap(s => s.players
    .filter(p => !isGoalie(p.position) && p.gamesPlayed > 0)
    .map(p => ({ ...p, pooler: s.poolerName })))
  const hasData = players.some(p => (p.simStats?.blockedShots ?? 0) > 0 || (p.simStats?.faceoffWins ?? 0) > 0)
  const hasHitsShots = players.some(p => (p.simStats?.hits ?? 0) > 0 || (p.simStats?.shots ?? 0) > 0)
  const top = [...players].sort((a, b) => (b.extraPoints ?? 0) - (a.extraPoints ?? 0))
  const gainers = top.slice(0, 15)
  const losers = top.slice(-10).reverse()

  const input = (name: string, value: number) => (
    <input name={name} type="number" step="0.01" min="-10" max="10" defaultValue={value}
      className="border rounded px-2 py-1 text-sm w-24" />
  )

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-lg shadow p-5 space-y-3">
        <h2 className="text-lg font-semibold text-gray-800">Simulateur de barème</h2>
        <p className="text-sm text-gray-600 max-w-3xl">
          Classement {season.season}{' '}avec le pointage actuel, et avec des points de plus par statistique. Mêmes
          alignements et mêmes périodes actives que le vrai classement. Rien n&apos;est enregistré : le classement
          officiel ne change pas. Les gardiens ne changent pas.
        </p>
        <form method="get" className="space-y-3">
          <input type="hidden" name="tab" value="bareme" />
          <table className="text-sm">
            <thead className="text-xs text-gray-500">
              <tr>
                <th className="text-left pr-4 pb-1">Statistique (points par unité)</th>
                <th className="text-left pr-3 pb-1">Défenseurs</th>
                <th className="text-left pb-1">Attaquants</th>
              </tr>
            </thead>
            <tbody>
              {STATS.map(s => (
                <tr key={s.key}>
                  <td className="pr-4 py-1 text-gray-700">{s.label}</td>
                  <td className="pr-3 py-1">{input(`d_${s.param}`, sim.D[s.key])}</td>
                  <td className="py-1">{input(`f_${s.param}`, sim.F[s.key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-700">
              Recalculer
            </button>
            <a href="/admin/donnees?tab=bareme" className="text-xs text-gray-500 underline">Barème proposé (document)</a>
            <a href={RECOMMENDED_HREF} className="text-xs text-gray-500 underline">Barème recommandé (22 déc.)</a>
          </div>
        </form>
        <p className="text-xs text-gray-400">
          Barème proposé : 0,25 par tir bloqué et 0,1 par mise au jeu nette (attaquants). Variante simple : 0 à
          « nette » et 0,02 à « gagnée ». « Seulement si positive » récompense les bons centres sans pénaliser les
          autres. Une valeur négative enlève des points.
        </p>
        {!hasData && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-3">
            Aucun tir bloqué ni mise au jeu en base pour cette saison : lance d&apos;abord
            {' '}<code>python import_game_extras.py --apply</code>.
          </p>
        )}
        {hasData && !hasHitsShots && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-3">
            Mises en échec et tirs au but pas encore importés : relance
            {' '}<code>python import_game_extras.py --apply</code>.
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
              {activeStats.map(s => <th key={s.key} className="px-3 py-2 text-right">{s.label.split(' (')[0]}</th>)}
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
                  {activeStats.map(s => <td key={s.key} className="px-3 py-2 text-right text-gray-600">{signed(r.byStat[s.key])}</td>)}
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
        <div className="space-y-6">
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
                    <th className="px-3 py-2 text-right">B</th>
                    <th className="px-3 py-2 text-right">TB</th>
                    <th className="px-3 py-2 text-right">MÉ</th>
                    <th className="px-3 py-2 text-right">Tirs</th>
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
                      <td className="px-3 py-2 text-right">{p.simStats?.goals ?? 0}</td>
                      <td className="px-3 py-2 text-right">{p.simStats?.blockedShots ?? 0}</td>
                      <td className="px-3 py-2 text-right">{p.simStats?.hits ?? 0}</td>
                      <td className="px-3 py-2 text-right">{p.simStats?.shots ?? 0}</td>
                      <td className="px-3 py-2 text-right">
                        {isDefense(p.position) ? '—' : signed((p.simStats?.faceoffWins ?? 0) - (p.simStats?.faceoffLosses ?? 0))}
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
      <LeagueSkatersTable skaters={skaters} sim={sim} goalPts={goalPts} assistPts={assistPts} />
    </div>
  )
}
