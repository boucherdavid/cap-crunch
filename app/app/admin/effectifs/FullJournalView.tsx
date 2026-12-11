/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  splitByOwner, toBasketLine, BasketCard, TradeCard, TAB_LABEL, TAB_BORDER, formatMoment, type TabKey,
} from '@/app/journal-transactions/journalCards'
import { FULL_JOURNAL_LIMIT, type FullJournal, type FullJournalEntry, type FullJournalFilters } from './journal-complet-actions'

const TYPE_OPTIONS: { value: TabKey; label: string }[] = [
  { value: 'tous', label: 'Tous' },
  { value: 'gestion', label: "Gestion d'effectifs" },
  { value: 'signatures', label: 'Signatures' },
  { value: 'ltir', label: 'LTIR' },
  { value: 'ballotage', label: 'Ballotage' },
  { value: 'echanges', label: 'Échanges' },
]

const AUTHOR_OPTIONS: { value: FullJournalFilters['author']; label: string }[] = [
  { value: 'tous', label: 'Tous' },
  { value: 'pooler', label: 'Pooler' },
  { value: 'admin', label: 'Admin' },
  { value: 'auto', label: 'Automatique' },
]

const TYPE_FR: Record<string, string> = { actif: 'actif', reserviste: 'réserviste', recrue: 'banque de recrues' }
const SCHEDULED_LABEL: Record<string, string> = { pending: 'Programmé', applying: 'En cours', applied: 'Appliqué', cancelled: 'Annulé', failed: 'Refusé' }
const SCHEDULED_CLS: Record<string, string> = {
  pending: 'bg-blue-100 text-blue-800', applying: 'bg-blue-100 text-blue-800', applied: 'bg-green-100 text-green-800',
  cancelled: 'bg-gray-100 text-gray-600', failed: 'bg-red-100 text-red-700',
}

function AuthorBadge({ e }: { e: FullJournalEntry }) {
  if (e.author === 'admin') {
    return <span className="text-xs px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">Admin{e.authorName ? ` (${e.authorName})` : ''}</span>
  }
  if (e.author === 'auto') {
    return <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">Automatique</span>
  }
  const detail = e.authorDetail === 'echange' ? ' (échange)' : e.authorDetail === 'ltir' ? ', approuvé par l’admin' : ''
  return <span className="text-xs px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">Pooler{e.authorName ? ` : ${e.authorName}` : ''}{detail}</span>
}

export default function FullJournalView({ journal, filters }: { journal: FullJournal; filters: FullJournalFilters }) {
  const count = journal.entries.length
  const counts = {
    pooler: journal.entries.filter(e => e.author === 'pooler').length,
    admin: journal.entries.filter(e => e.author === 'admin').length,
    auto: journal.entries.filter(e => e.author === 'auto').length,
  }

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Journal complet</h1>
        <p className="text-sm text-gray-500 mt-1">
          Tous les mouvements de la saison {journal.season ?? ''}, faits par les poolers et par l&apos;admin, selon la date effective.
          Les saisies de reconstruction restent dans l&apos;onglet Historique.
        </p>
      </div>

      <form method="get" className="bg-white rounded-lg shadow p-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="journal" />
        <label className="text-xs text-gray-600">
          Du
          <input type="date" name="du" defaultValue={filters.from} className="block border rounded px-2 py-1 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Au
          <input type="date" name="au" defaultValue={filters.to} className="block border rounded px-2 py-1 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Fait par
          <select name="auteur" defaultValue={filters.author} className="block border rounded px-2 py-1 text-sm">
            {AUTHOR_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">
          Pooler
          <select name="pooler" defaultValue={filters.poolerId} className="block border rounded px-2 py-1 text-sm">
            <option value="">Tous</option>
            {journal.poolers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">
          Type
          <select name="type" defaultValue={filters.type} className="block border rounded px-2 py-1 text-sm">
            {TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <button type="submit" className="px-3 py-1.5 rounded bg-slate-800 text-white text-sm hover:bg-slate-700">Filtrer</button>
        <a href="/admin/effectifs?tab=journal" className="text-xs text-gray-500 hover:text-gray-700 pb-2">Réinitialiser</a>
      </form>

      {journal.scheduled.length > 0 && (
        <div className="bg-white rounded-lg shadow p-4 space-y-2">
          <h2 className="text-sm font-semibold text-gray-700">Changements programmés</h2>
          <p className="text-xs text-gray-500">En attente, et résolus depuis 7 jours. Le pooler peut annuler un changement en attente jusqu&apos;à la veille, dans Gestion d&apos;effectifs.</p>
          <ul className="divide-y divide-gray-100">
            {journal.scheduled.map(m => (
              <li key={m.id} className="py-2 text-sm">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium text-gray-800">{m.poolerName}</span>
                  <span className="text-gray-500">{new Date(`${m.effectiveDate}T12:00:00Z`).toLocaleDateString('fr-CA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${SCHEDULED_CLS[m.status]}`}>{SCHEDULED_LABEL[m.status]}</span>
                </div>
                <p className="text-gray-700">
                  {m.items.map(i => `${i.playerName} : ${TYPE_FR[i.oldType]} → ${TYPE_FR[i.newType]}`).join(' · ')}
                </p>
                {m.resultMessage && m.status !== 'pending' && <p className="text-xs text-gray-500">{m.resultMessage}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-sm text-gray-600">
        {count} soumission{count > 1 ? 's' : ''} · Pooler : {counts.pooler} · Admin : {counts.admin}
        {counts.auto > 0 && <> · Automatique : {counts.auto}</>}
      </p>
      {journal.truncated && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
          Plus de {FULL_JOURNAL_LIMIT} soumissions dans cette période : seules les {FULL_JOURNAL_LIMIT} plus récentes sont lues. Réduis la plage de dates.
        </p>
      )}

      {count === 0 ? (
        <p className="text-sm text-gray-400">Aucun mouvement pour ces filtres.</p>
      ) : (
        <div className="space-y-2">
          {journal.entries.map(e => {
            const items = e.tx.transaction_items ?? []
            const showNotes = e.tx.notes && !['Gestion d\'effectifs', 'Ballotage', 'Échange entre poolers'].includes(e.tx.notes)
            return (
              <div key={e.tx.id} className={`bg-white rounded-lg shadow p-3 border-l-4 ${TAB_BORDER[e.tab]}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-medium text-gray-700">{TAB_LABEL[e.tab]}</span>
                    <AuthorBadge e={e} />
                  </div>
                  <span className="text-xs text-gray-500">{formatMoment(e.tx.created_at)}</span>
                </div>
                {showNotes && <p className="mb-2 text-xs text-gray-500 italic">Note : {e.tx.notes}</p>}
                {e.tx.override_note && (
                  <p className="mb-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
                    Règle contournée par l&apos;admin : {e.tx.override_note}
                  </p>
                )}
                {e.tab === 'echanges' ? (
                  <TradeCard items={items} />
                ) : (
                  <div className="space-y-3">
                    {splitByOwner(items).map(({ owner, items: its }: { owner: string; items: any[] }) => (
                      <div key={owner}>
                        <p className="text-xs font-semibold text-gray-500 uppercase mb-1">{owner}</p>
                        <BasketCard lines={its.map(toBasketLine)} highlightPlayer="" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
