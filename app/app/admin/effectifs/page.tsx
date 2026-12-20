import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect } from 'next/navigation'
import { AdminTabBar } from '@/components/AdminTabBar'
import GestionEffectifsManager from '@/app/gestion-effectifs/GestionEffectifsManager'
import TransactionBuilder from '../transactions/TransactionBuilder'
import HistoriqueManager from '../historique/HistoriqueManager'
import { getHistLogAction } from '../historique/historique-actions'
import CapWatchManager from './CapWatchManager'
import TradeApprovalManager from './TradeApprovalManager'
import SharedTradeChats from './SharedTradeChats'
import LtirApprovalManager from './LtirApprovalManager'
import LtirSettingsForm from './LtirSettingsForm'
import { fetchLtirSettings } from '@/lib/injuries'
import MarqueurReportView from './MarqueurReportView'
import CorrectionsManager from './CorrectionsManager'
import { buildMarqueurReport, type MarqueurReport } from '@/lib/marqueur'
import MarqueurJournalSection from './MarqueurJournalSection'
import FullJournalView from './FullJournalView'
import { loadFullJournal, parseFullJournalFilters, type FullJournal, type FullJournalFilters } from './journal-complet-actions'
import { loadMarqueurJournal, type MarqueurJournal } from './marqueur-actions'
import type { LtirSettings } from '@/lib/ltirEligibility'
import { loadCapWatchDataAction, getPendingTradeOffersForAdminAction, getPendingLtirRequestsForAdminAction, getSharedTradeChatsForAdminAction, type SharedTradeChatView } from './cap-watch-actions'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'mouvements',   label: 'Mouvements' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'approbation',  label: 'Approbation' },
  { id: 'journal',      label: 'Journal complet' },
  { id: 'historique',   label: 'Historique' },
  { id: 'corrections',  label: 'Corrections' },
  { id: 'conformite',   label: 'Conformité cap' },
  { id: 'marqueur',     label: 'Marqueur' },
]

export default async function AdminEffectifsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; du?: string; au?: string; auteur?: string; pooler?: string; type?: string }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: me } = await supabase.from('poolers').select('is_admin').eq('id', user.id).single()
  if (!me?.is_admin) redirect('/')

  const sp = await searchParams
  const { tab = 'mouvements' } = sp
  const activeTab = TABS.some(t => t.id === tab) ? tab : 'mouvements'

  // ── Conformité cap ──────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let saisonConformite: any = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let capWatchData: any = { entries: [], unsignedMultiplier: 1.20, capDeadlineDays: 7 }
  if (activeTab === 'conformite') {
    const { data: sr } = await supabase.from('pool_seasons').select('id, season').eq('is_active', true).eq('is_playoff', false).single()
    saisonConformite = sr
    if (saisonConformite) {
      capWatchData = await loadCapWatchDataAction(saisonConformite.id)
    }
  }

  // ── Approbation (transactions entre poolers) — David, 2026-09-21 ────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let saisonApprobation: any = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pendingTradeOffers: any[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pendingLtirRequests: any[] = []
  let sharedTradeChats: SharedTradeChatView[] = []
  let ltirSettings: LtirSettings | null = null
  if (activeTab === 'approbation') {
    ltirSettings = await fetchLtirSettings(supabase)
    const { data: sr } = await supabase.from('pool_seasons').select('id, season').eq('is_active', true).eq('is_playoff', false).single()
    saisonApprobation = sr
    if (saisonApprobation) {
      const [to, ltir, chats] = await Promise.all([
        getPendingTradeOffersForAdminAction(saisonApprobation.id),
        getPendingLtirRequestsForAdminAction(saisonApprobation.id),
        getSharedTradeChatsForAdminAction(saisonApprobation.id),
      ])
      pendingTradeOffers = to.offers ?? []
      pendingLtirRequests = ltir
      sharedTradeChats = chats
    }
  }

  // ── Mouvements ────────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let poolersMouvements: any[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let saisonMouvements: any = null
  if (activeTab === 'mouvements') {
    const [pr, sr] = await Promise.all([
      supabase.from('poolers').select('id, name').order('name'),
      supabase.from('pool_seasons').select('id, season, pool_cap, delai_reactivation_jours, duree_min_ltir_jours, max_signatures_al, max_signatures_ltir, gestion_effectifs_ouvert, is_playoff').eq('is_active', true).eq('is_playoff', false).single(),
    ])
    poolersMouvements = pr.data ?? []
    saisonMouvements = sr.data
  }

  // ── Transactions ──────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let poolersTx: any[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let saisonTx: any = null
  if (activeTab === 'transactions') {
    const [pr, sr] = await Promise.all([
      supabase.from('poolers').select('id, name').order('name'),
      supabase.from('pool_seasons').select('id, season, pool_cap').eq('is_active', true).eq('is_playoff', false).single(),
    ])
    poolersTx = pr.data ?? []
    saisonTx = sr.data
  }

  // ── Historique ────────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let poolersHist: any[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let saisonHist: any = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let initialLog: any = []
  if (activeTab === 'historique') {
    const db = createAdminClient()
    const [sr, pr] = await Promise.all([
      db.from('pool_seasons').select('id, season').eq('is_active', true).eq('is_playoff', false).single(),
      db.from('poolers').select('id, name').order('name'),
    ])
    saisonHist = sr.data
    poolersHist = pr.data ?? []
    if (saisonHist) {
      initialLog = await getHistLogAction(saisonHist.id)
    }
  }

  // ── Journal complet (David, 2026-12-11) ──────────────────────────────────
  let fullJournal: FullJournal | null = null
  let fullJournalFilters: FullJournalFilters | null = null
  if (activeTab === 'journal') {
    fullJournalFilters = parseFullJournalFilters(sp)
    fullJournal = await loadFullJournal(fullJournalFilters)
  }

  // ── Corrections de mouvements des poolers (David, 2026-11-05) ─────────────
  let poolersCorr: { id: string; name: string }[] = []
  let saisonCorrId: number | null = null
  if (activeTab === 'corrections') {
    const [pr, sr] = await Promise.all([
      supabase.from('poolers').select('id, name').order('name'),
      supabase.from('pool_seasons').select('id').eq('is_active', true).eq('is_playoff', false).single(),
    ])
    poolersCorr = (pr.data ?? []) as { id: string; name: string }[]
    saisonCorrId = (sr.data?.id as number | undefined) ?? null
  }

  // ── Comparaison avec Marqueur.com (David, 2026-10-05) ──────────────────────
  let marqueurReport: MarqueurReport | null = null
  let marqueurJournal: MarqueurJournal | null = null
  if (activeTab === 'marqueur') [marqueurReport, marqueurJournal] = await Promise.all([buildMarqueurReport(), loadMarqueurJournal()])

  return (
    <div>
      <AdminTabBar tabs={TABS} activeTab={activeTab} basePath="/admin/effectifs" />

      {/* ── Journal complet ── */}
      {activeTab === 'journal' && fullJournal && fullJournalFilters && (
        <FullJournalView journal={fullJournal} filters={fullJournalFilters} />
      )}

      {/* ── Corrections ── */}
      {activeTab === 'corrections' && (
        <div className="max-w-5xl">
          {saisonCorrId
            ? <CorrectionsManager poolers={poolersCorr} saisonId={saisonCorrId} initialPoolerId={activeTab === 'corrections' ? sp.pooler : undefined} />
            : <p className="text-sm text-gray-500">Aucune saison régulière active.</p>}
        </div>
      )}

      {/* ── Marqueur ── */}
      {activeTab === 'marqueur' && marqueurReport && (
        <div className="max-w-5xl">
          {marqueurJournal && <MarqueurJournalSection journal={marqueurJournal} />}
          <MarqueurReportView report={marqueurReport} />
        </div>
      )}

      {/* ── Mouvements ── */}
      {activeTab === 'mouvements' && (
        <div className="max-w-6xl">
          <h1 className="text-2xl font-bold text-gray-800 mb-1">{'Gestion d\'effectifs'}</h1>
          <p className="text-sm text-gray-500 mb-6">
            Plusieurs actions peuvent être combinées en une seule soumission.
            La date effective est celle de la soumission, sauf si forcée manuellement.
          </p>
          {!saisonMouvements
            ? <p className="text-gray-500">Aucune saison active.</p>
            : <GestionEffectifsManager
                isAdmin
                poolers={poolersMouvements}
                saisonId={saisonMouvements.id}
                season={saisonMouvements.season}
                poolCap={Number(saisonMouvements.pool_cap)}
                delaiReactivationJours={saisonMouvements.delai_reactivation_jours ?? 3}
                dureeMinLtirJours={saisonMouvements.duree_min_ltir_jours ?? 0}
                maxSignaturesAl={saisonMouvements.max_signatures_al ?? 10}
                maxSignaturesLtir={saisonMouvements.max_signatures_ltir ?? 2}
              />
          }
        </div>
      )}

      {/* ── Transactions ── */}
      {activeTab === 'transactions' && (
        <div>
          <h1 className="text-2xl font-bold text-gray-800 mb-1">Transactions</h1>
          {saisonTx && <p className="text-gray-500 text-sm mb-6">Saison {saisonTx.season}</p>}
          {!saisonTx
            ? <p className="text-gray-400">Aucune saison active.</p>
            : <TransactionBuilder poolers={poolersTx} saison={saisonTx} />
          }
        </div>
      )}

      {/* ── Historique ── */}
      {activeTab === 'historique' && (
        <div className="max-w-6xl space-y-4">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Historique des transactions</h1>
            {saisonHist && (
              <p className="text-sm text-gray-500 mt-1">
                Saison active : <span className="font-medium">{saisonHist.season}</span> — Saisie des données historiques pour validation.
              </p>
            )}
          </div>
          {!saisonHist
            ? <p className="text-gray-500">Aucune saison régulière active.</p>
            : <HistoriqueManager
                poolers={poolersHist}
                poolSeasonId={saisonHist.id}
                initialLog={initialLog}
              />
          }
        </div>
      )}

      {/* ── Conformité cap ── */}
      {activeTab === 'conformite' && (
        <div>
          <h1 className="text-2xl font-bold text-gray-800 mb-1">Conformité cap</h1>
          <p className="text-sm text-gray-500 mb-6 max-w-2xl">
            Un joueur RFA sans contrat pour la saison compte un salaire estimé (à partir de son
            salaire précédent) plutôt que 0 $ ; un UFA sans contrat compte 0 $. Les deux sont
            suivis ici. « Vérifier les signatures » détecte les
            vrais contrats fraîchement importés et notifie le pooler concerné s&apos;il dépasse
            alors le plafond — passé le délai, seul un clic ici peut libérer le joueur.
          </p>
          {!saisonConformite
            ? <p className="text-gray-500">Aucune saison active.</p>
            : <CapWatchManager
                saisonId={saisonConformite.id}
                initialEntries={capWatchData.entries ?? []}
                initialMultiplier={capWatchData.unsignedMultiplier ?? 1.20}
                initialDeadlineDays={capWatchData.capDeadlineDays ?? 7}
              />
          }
        </div>
      )}

      {/* ── Approbation (transactions entre poolers + demandes de LTIR) ── */}
      {activeTab === 'approbation' && (
        <div className="max-w-4xl space-y-8">
          <div>
            <h1 className="text-2xl font-bold text-gray-800 mb-1">Approbation</h1>
            <p className="text-sm text-gray-500">
              Transactions entre poolers acceptées par les deux parties, et demandes de LTIR —
              en attente de ton approbation avant que quoi que ce soit ne bouge.
            </p>
          </div>

          {!saisonApprobation ? (
            <p className="text-gray-500">Aucune saison active.</p>
          ) : (
            <>
              <div>
                <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Transactions entre poolers</h2>
                <TradeApprovalManager initialOffers={pendingTradeOffers} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-1">Discussions d&apos;échange partagées</h2>
                <p className="text-xs text-gray-500 mb-3">
                  Visibles seulement quand les deux poolers ont accepté de te les montrer, et supprimées 7 jours après la fin de l&apos;échange.
                </p>
                <SharedTradeChats chats={sharedTradeChats} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Demandes de LTIR</h2>
                <LtirApprovalManager initialRequests={pendingLtirRequests} />
              </div>
            </>
          )}
          {ltirSettings && (
            <div>
              <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Réglages d&apos;admissibilité LTIR</h2>
              <LtirSettingsForm initialSettings={ltirSettings} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
