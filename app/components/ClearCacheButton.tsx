'use client'

import { useState } from 'react'

/**
 * « Vider le cache de l'app » (David, 2026-11-29) — pour un pooler dont l'app n'affiche pas la
 * dernière version. Vide les caches du navigateur et force la mise à jour du service worker, puis
 * recharge. Le service worker n'est PAS désinscrit : ça couperait les notifications push de
 * l'appareil. La connexion et les préférences (localStorage) sont gardées.
 */
export default function ClearCacheButton({ className = '' }: { className?: string }) {
  const [busy, setBusy] = useState(false)

  async function handleClick() {
    if (!window.confirm('Vider le cache de l’app ? À faire si l’app n’affiche pas les dernières nouveautés. Tu restes connecté et tes notifications restent actives.')) return
    setBusy(true)
    try {
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map(k => caches.delete(k)))
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations()
        await Promise.all(regs.map(r => r.update().catch(() => undefined)))
      }
    } catch (err) {
      console.error('[cache] nettoyage incomplet', err)
    }
    window.location.reload()
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      className={`px-4 py-2 text-sm font-medium rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 ${className}`}
    >
      {busy ? 'Nettoyage…' : 'Vider le cache de l’app'}
    </button>
  )
}
