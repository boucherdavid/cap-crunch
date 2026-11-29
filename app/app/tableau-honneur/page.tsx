import { createClient } from '@/lib/supabase/server'
import { getHonorRoll, type HonorRoll } from '@/lib/honorRoll'
import { fmtPts } from '@/lib/nhl-stats'
import FinalStandingsAdmin from './FinalStandingsAdmin'

export const metadata = { title: "Tableau d'honneur" }
export const dynamic = 'force-dynamic'

const MEDAL = ['🥇', '🥈', '🥉']
const PLACE_LABEL = ['1re', '2e', '3e', '4e', '5e']

export default async function TableauHonneurPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: me } = user
    ? await supabase.from('poolers').select('is_admin').eq('id', user.id).maybeSingle()
    : { data: null }
  const isAdmin = !!me?.is_admin

  let roll: HonorRoll | null = null
  try {
    roll = await getHonorRoll()
  } catch (err) {
    console.error('[tableau-honneur]', err)
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      {isAdmin && <FinalStandingsAdmin />}

      {!roll ? (
        <p className="text-sm text-red-600">Le tableau d&apos;honneur est indisponible pour le moment.</p>
      ) : roll.seasons.length === 0 ? (
        <p className="text-sm text-gray-500">Aucune saison enregistrée pour l&apos;instant.</p>
      ) : (
        <>
          <section className="bg-white rounded-lg shadow overflow-hidden">
            <h2 className="bg-slate-800 px-5 py-3 text-white font-bold text-sm uppercase tracking-wide">Bilan</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-400 uppercase tracking-wide">
                  <tr>
                    <th className="px-2 sm:px-4 py-2 text-left sticky left-0 z-10 bg-gray-50">Pooler</th>
                    <th className="px-2 py-2" title="Saisons jouées">Saisons</th>
                    {PLACE_LABEL.map((l, i) => (
                      <th key={l} className="px-2 py-2 whitespace-nowrap">{MEDAL[i] ? `${MEDAL[i]} ` : ''}{l}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {roll.bilan.map(r => (
                    <tr key={r.key}>
                      <td className="px-2 sm:px-4 py-2.5 font-semibold text-gray-800 sticky left-0 z-10 bg-white">{r.name}</td>
                      <td className="px-2 py-2.5 text-center text-gray-600">{r.seasons}</td>
                      {r.places.map((n, i) => (
                        <td key={i} className={`px-2 py-2.5 text-center ${i === 0 && n > 0 ? 'font-bold text-amber-600' : 'text-gray-600'}`}>
                          {n > 0 ? n : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-2 text-xs text-gray-400 border-t border-gray-100">
              Saisons 2011-12 à 2025-26 : bilan de Marqueur.com. Les saisons suivantes s&apos;y ajoutent dès qu&apos;elles sont terminées.
            </p>
          </section>

          <section>
            <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">Saison par saison</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {roll.seasons.map(s => (
                <div key={s.season} className="bg-white rounded-lg shadow p-4">
                  <p className="font-bold text-gray-800 mb-2">{s.season}</p>
                  <ol className="space-y-1 text-sm">
                    {s.places.map(p => (
                      <li key={p.rank} className={`flex items-center gap-2 ${p.rank > 3 ? 'text-gray-500' : 'text-gray-800'}`}>
                        <span className="w-6 text-center shrink-0">{MEDAL[p.rank - 1] ?? `${p.rank}.`}</span>
                        <span className={`flex-1 ${p.rank === 1 ? 'font-semibold' : ''}`}>{p.name}</span>
                        {p.points !== null && <span className="text-xs text-gray-400">{fmtPts(p.points)} pts</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
