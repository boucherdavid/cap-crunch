'use client'

// Tous les patineurs de la LNH avec le barème simulé (David, 2026-12-22) : rang actuel (points du
// pool) contre rang simulé, par position. Filtres et tri dans le navigateur, sans relecture.
import { useMemo, useState } from 'react'
import { simulatedBreakdown, type ScoringSimulation } from '@/lib/scoringSimulation'
import type { LeagueSkater } from './leagueSkaters'

type Row = LeagueSkater & {
  base: number; sim: number; extra: number; foNet: number; rankBase: number; rankSim: number; move: number
}
type SortKey = 'rankSim' | 'rankBase' | 'move' | 'gp' | 'goals' | 'assists' | 'base' | 'blockedShots' | 'hits' | 'shots' | 'foNet' | 'extra' | 'sim'

const fmt = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 1 })
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n))

export default function LeagueSkatersTable({ skaters, sim, goalPts, assistPts }: {
  skaters: LeagueSkater[]
  sim: ScoringSimulation
  goalPts: number
  assistPts: number
}) {
  const [pos, setPos] = useState<'F' | 'D'>('F')
  const [minGp, setMinGp] = useState(10)
  const [pace82, setPace82] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'rankSim', asc: true })

  const rows = useMemo(() => {
    const isD = (p: string) => p.toUpperCase().includes('D')
    const list = skaters
      .filter(s => (pos === 'D' ? isD(s.position) : !isD(s.position)) && s.gp >= minGp)
      .map(s => {
        const scale = pace82 && s.gp > 0 ? 82 / s.gp : 1
        const b = simulatedBreakdown(s.position, s, sim)
        const extra = Object.values(b).reduce((a, v) => a + v, 0) * scale
        const base = (s.goals * goalPts + s.assists * assistPts) * scale
        return { ...s, base, extra, sim: base + extra, foNet: s.faceoffWins - s.faceoffLosses, rankBase: 0, rankSim: 0, move: 0 }
      })
    const byBase = [...list].sort((a, b) => b.base - a.base || a.name.localeCompare(b.name))
    byBase.forEach((r, i) => { r.rankBase = i + 1 })
    const bySim = [...list].sort((a, b) => b.sim - a.sim || a.name.localeCompare(b.name))
    bySim.forEach((r, i) => { r.rankSim = i + 1; r.move = r.rankBase - r.rankSim })
    return list as Row[]
  }, [skaters, sim, goalPts, assistPts, pos, minGp, pace82])

  const sorted = useMemo(() => {
    const dir = sort.asc ? 1 : -1
    return [...rows].sort((a, b) => (a[sort.key] - b[sort.key]) * dir || a.rankSim - b.rankSim)
  }, [rows, sort])
  const shown = showAll ? sorted : sorted.slice(0, 200)

  function th(key: SortKey, label: string, title?: string) {
    const active = sort.key === key
    return (
      <th className="px-2 py-2 text-right whitespace-nowrap">
        <button type="button" title={title}
          onClick={() => setSort(s => ({ key, asc: s.key === key ? !s.asc : key.startsWith('rank') }))}
          className={`hover:text-gray-800 ${active ? 'text-gray-900 font-semibold' : ''}`}>
          {label}{active ? (sort.asc ? ' ▲' : ' ▼') : ''}
        </button>
      </th>
    )
  }

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="p-5 space-y-3">
        <h2 className="text-lg font-semibold text-gray-800">Tous les joueurs de la LNH</h2>
        <p className="text-sm text-gray-600 max-w-3xl">
          Saison complète de chaque patineur, tous ses matchs, avec les pondérations du formulaire du haut. Rangs
          calculés séparément pour les attaquants et les défenseurs, parmi les joueurs affichés par le filtre de matchs.
        </p>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <div className="flex rounded border overflow-hidden">
            {(['F', 'D'] as const).map(p => (
              <button key={p} type="button" onClick={() => setPos(p)}
                className={`px-3 py-1.5 ${pos === p ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>
                {p === 'F' ? 'Attaquants' : 'Défenseurs'}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-gray-600">
            Matchs minimum
            <input type="number" min={1} max={82} value={minGp}
              onChange={e => setMinGp(Math.max(1, Number(e.target.value) || 1))}
              className="border rounded px-2 py-1 w-20" />
          </label>
          <label className="flex items-center gap-2 text-gray-600">
            <input type="checkbox" checked={pace82} onChange={e => setPace82(e.target.checked)} />
            Rythme de 82 matchs
          </label>
          <label className="flex items-center gap-2 text-gray-600">
            <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
            Afficher les {rows.length} joueurs (sinon les 200 premiers)
          </label>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[70vh] overflow-y-auto border-t">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500 sticky top-0 z-10">
            <tr>
              {th('rankSim', 'Rang simulé')}
              <th className="px-2 py-2 text-left">Joueur</th>
              <th className="px-2 py-2 text-left">Pooler</th>
              {th('gp', 'PJ')}
              {th('goals', 'B')}
              {th('assists', 'A')}
              {th('base', 'Pts actuels')}
              {th('rankBase', 'Rang actuel')}
              {th('blockedShots', 'TB', 'Tirs bloqués')}
              {th('hits', 'MÉ', 'Mises en échec')}
              {th('shots', 'Tirs', 'Tirs au but')}
              {th('foNet', 'MAJ nettes', 'Mises au jeu gagnées − perdues')}
              {th('extra', 'De plus')}
              {th('sim', 'Pts simulés')}
              {th('move', 'Écart')}
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.id} className="border-t hover:bg-gray-50">
                <td className="px-2 py-1.5 text-right font-semibold">{r.rankSim}</td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  {r.name} <span className="text-xs text-gray-400">{r.position} · {r.team}</span>
                </td>
                <td className={`px-2 py-1.5 whitespace-nowrap ${r.owner ? 'text-gray-700' : 'text-green-700'}`}>{r.owner ?? 'Disponible'}</td>
                <td className="px-2 py-1.5 text-right">{r.gp}</td>
                <td className="px-2 py-1.5 text-right">{r.goals}</td>
                <td className="px-2 py-1.5 text-right">{r.assists}</td>
                <td className="px-2 py-1.5 text-right">{fmt(r.base)}</td>
                <td className="px-2 py-1.5 text-right text-gray-500">{r.rankBase}</td>
                <td className="px-2 py-1.5 text-right">{r.blockedShots}</td>
                <td className="px-2 py-1.5 text-right">{r.hits}</td>
                <td className="px-2 py-1.5 text-right">{r.shots}</td>
                <td className="px-2 py-1.5 text-right">{signed(r.foNet)}</td>
                <td className="px-2 py-1.5 text-right">{signed(r.extra)}</td>
                <td className="px-2 py-1.5 text-right font-semibold">{fmt(r.sim)}</td>
                <td className={`px-2 py-1.5 text-right ${r.move > 0 ? 'text-green-700' : r.move < 0 ? 'text-red-700' : 'text-gray-400'}`}>
                  {r.move > 0 ? `▲ ${r.move}` : r.move < 0 ? `▼ ${-r.move}` : '='}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 text-xs text-gray-400">
        Statistiques de la LNH ; totaux de la saison en cours, ou ramenés à 82 matchs. Seuls les joueurs de notre base ont des données.
      </p>
    </div>
  )
}
