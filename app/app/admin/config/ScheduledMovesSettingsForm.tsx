'use client'

import { useEffect, useState } from 'react'
import { getScheduledMovesMaxDaysAction, updateScheduledMovesMaxDaysAction } from './scheduled-moves-settings-actions'

// Horizon des changements programmés de Gestion d'effectifs (David, 2026-12-11).
export default function ScheduledMovesSettingsForm() {
  const [value, setValue] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    getScheduledMovesMaxDaysAction().then(v => { if (!cancelled) setValue(String(v)) })
    return () => { cancelled = true }
  }, [])

  const days = Number(value)
  const valid = Number.isInteger(days) && days >= 1 && days <= 30

  const handleSave = async () => {
    setSaving(true); setMsg(null)
    const result = await updateScheduledMovesMaxDaysAction(days)
    setSaving(false)
    setMsg(result.error ? { text: result.error, error: true } : { text: 'Horizon enregistré', error: false })
  }

  return (
    <div className="bg-white rounded-lg shadow p-5 space-y-3 mt-6">
      <div>
        <h2 className="text-sm font-semibold text-gray-800">Changements programmés</h2>
        <p className="text-xs text-gray-500 mt-1">
          Nombre de jours à l&apos;avance pour lesquels un pooler peut programmer des changements actif ↔ réserviste dans Gestion d&apos;effectifs (7 par défaut).
        </p>
      </div>
      {value === null ? (
        <p className="text-sm text-gray-400">Chargement…</p>
      ) : (
        <div>
          <label htmlFor="scheduled-days" className="block text-xs font-medium text-gray-600 mb-1">Horizon maximal</label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="scheduled-days"
              type="number" min={1} max={30} step={1}
              value={value}
              onChange={e => setValue(e.target.value)}
              className="w-20 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <span className="text-xs text-gray-400">jours</span>
          </div>
        </div>
      )}
      <div className="flex items-center gap-3">
        <button onClick={handleSave} disabled={saving || value === null || !valid}
          className="bg-gray-100 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-200 disabled:opacity-40">
          {saving ? 'Enregistrement...' : 'Enregistrer'}
        </button>
        {msg && <span className={`text-xs ${msg.error ? 'text-red-700' : 'text-green-700'}`}>{msg.text}</span>}
      </div>
    </div>
  )
}
