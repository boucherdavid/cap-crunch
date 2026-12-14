'use client'

import { useState } from 'react'
import { unsignedLabel, type SimState } from './useSimState'

// Salaires fictifs de la saison suivante (David, 2026-12-14) : pour chaque joueur de l'alignement
// simulé sans contrat cette saison-là, un multiple de son salaire actuel ou un montant libre.
// Tout est à 0 $ par défaut ; un vrai contrat remplace toujours le montant fictif (useSimState).

const MULTIPLIERS = [1, 1.5, 2, 3]
const MAX_CAP = 50_000_000

const fmt = (n: number) =>
  new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
const fmtMillions = (n: number) => new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 3, useGrouping: false }).format(n / 1_000_000)
const fmtMult = (m: number) => `${String(m).replace('.', ',')}x`

function AmountInput({ value, onChange, label }: { value: number; onChange: (cap: number) => void; label: string }) {
  // Texte en cours de frappe (« 2, »), gardé tel quel jusqu'à la sortie du champ.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-1 text-xs text-gray-500">
      <input
        type="text"
        inputMode="decimal"
        value={draft ?? (value > 0 ? fmtMillions(value) : '')}
        onChange={e => {
          const text = e.target.value
          setDraft(text)
          const millions = Number(text.trim().replace(',', '.'))
          if (Number.isFinite(millions) && millions >= 0) onChange(Math.min(MAX_CAP, Math.round(millions * 1_000_000)))
        }}
        onBlur={() => setDraft(null)}
        placeholder="ex. 2,5"
        aria-label={label}
        className="w-16 border border-gray-300 rounded px-1.5 py-1 text-xs text-right bg-white focus:outline-none focus:ring-2 focus:ring-violet-400"
      />
      M$
    </span>
  )
}

export default function FictionalSalaries({ state, nextSeason }: { state: SimState; nextSeason?: string }) {
  const players = state.fictionalCandidates
  if (!nextSeason || players.length === 0) return null

  const atZero = players.filter(e => e.capNumber <= 0 && e.currentCap > 0)

  return (
    <div className="mb-3 rounded-lg border border-violet-200 bg-violet-50 p-3">
      <p className="text-xs font-semibold text-violet-900 uppercase tracking-wide">Salaires à estimer</p>
      <p className="text-[11px] text-gray-600 mt-0.5 mb-2">
        Ces joueurs n&apos;ont pas de contrat pour {nextSeason}. Donne-leur un salaire fictif : un multiple de leur salaire actuel ou un montant de ton choix.
      </p>
      <ul className="divide-y divide-violet-100">
        {players.map(e => (
          <li key={e.key} className="py-2">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate text-gray-800">
                {e.playerName} <span className="text-[11px] text-gray-500">{unsignedLabel(e.next.status)}</span>
              </span>
              <span className={`shrink-0 text-xs font-medium ${e.fictional ? 'text-violet-700' : 'text-gray-400'}`}>{fmt(e.capNumber)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mt-1.5">
              <span className="inline-flex rounded border border-gray-300 overflow-hidden text-xs">
                {[0, ...(e.currentCap > 0 ? MULTIPLIERS : [])].map((m, i) => {
                  const cap = Math.round(e.currentCap * m)
                  return (
                    <button
                      key={m}
                      onClick={() => state.setFictional([[e.playerId, cap]])}
                      aria-pressed={e.capNumber === cap}
                      className={`px-2 py-1 ${i > 0 ? 'border-l border-gray-300' : ''} ${e.capNumber === cap ? 'bg-violet-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                    >
                      {m === 0 ? '0 $' : fmtMult(m)}
                    </button>
                  )
                })}
              </span>
              <AmountInput
                value={e.capNumber}
                onChange={cap => state.setFictional([[e.playerId, cap]])}
                label={`Salaire fictif de ${e.playerName}, en millions`}
              />
              <span className="text-[11px] text-gray-500">{e.currentCap > 0 ? `Actuel : ${fmt(e.currentCap)}` : 'Aucun salaire actuel'}</span>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 mt-2">
        <button
          onClick={() => state.setFictional(atZero.map(e => [e.playerId, e.currentCap]))}
          disabled={atZero.length === 0}
          className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-violet-300 bg-white text-violet-800 hover:bg-violet-100 disabled:opacity-40"
        >
          Mettre à 1x ceux qui sont à 0 $
        </button>
        <button
          onClick={() => state.setFictional(players.map(e => [e.playerId, 0]))}
          disabled={state.fictionalCount === 0 && !players.some(e => e.fictional)}
          className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40"
        >
          Tout remettre à 0 $
        </button>
      </div>
    </div>
  )
}
