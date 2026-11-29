'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { fmtPts } from '@/lib/nhl-stats'
import { previewFinalStandingsAction, saveFinalStandingsAction, type FinalStandingPreview } from './actions'

/** Admin : enregistre le classement final de la saison active au tableau d'honneur (David, 2026-11-29). */
export default function FinalStandingsAdmin() {
  const router = useRouter()
  const [preview, setPreview] = useState<FinalStandingPreview | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [isPending, startTransition] = useTransition()

  function load() {
    setMsg(null)
    startTransition(async () => {
      const res = await previewFinalStandingsAction()
      if ('error' in res) { setMsg({ ok: false, text: res.error }); return }
      setPreview(res)
    })
  }

  function save() {
    if (!preview) return
    if (preview.alreadyRecorded && !window.confirm(`La saison ${preview.season} est déjà enregistrée. La remplacer par ce classement ?`)) return
    startTransition(async () => {
      const res = await saveFinalStandingsAction()
      if (res.error) { setMsg({ ok: false, text: res.error }); return }
      setMsg({ ok: true, text: `Classement final de la saison ${preview.season} enregistré.` })
      setPreview(null)
      router.refresh()
    })
  }

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm">
      <p className="font-semibold text-amber-900">Admin : fin de saison</p>
      <p className="text-amber-800 mt-1">
        À la fin de la saison, enregistre le classement final de la saison active. Il s&apos;ajoute au tableau d&apos;honneur et au bilan.
      </p>
      {!preview ? (
        <button type="button" onClick={load} disabled={isPending}
          className="mt-3 px-4 py-2 rounded bg-amber-600 text-white font-medium hover:bg-amber-700 disabled:opacity-50">
          {isPending ? 'Chargement…' : 'Enregistrer le classement final'}
        </button>
      ) : (
        <div className="mt-3">
          <p className="font-medium text-gray-800 mb-2">
            Aperçu : saison {preview.season}{preview.alreadyRecorded ? ' (déjà enregistrée, sera remplacée)' : ''}
          </p>
          <ol className="bg-white rounded border border-amber-100 divide-y divide-gray-100 mb-3">
            {preview.rows.map(r => (
              <li key={r.poolerId} className="flex px-3 py-1.5">
                <span className="w-6 text-gray-500">{r.rank}.</span>
                <span className="flex-1">{r.name}</span>
                <span className="text-gray-500">{fmtPts(r.points)} pts</span>
              </li>
            ))}
          </ol>
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={isPending}
              className="px-4 py-2 rounded bg-amber-600 text-white font-medium hover:bg-amber-700 disabled:opacity-50">
              {isPending ? 'Enregistrement…' : 'Confirmer'}
            </button>
            <button type="button" onClick={() => setPreview(null)} disabled={isPending}
              className="px-4 py-2 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">
              Annuler
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
    </div>
  )
}
