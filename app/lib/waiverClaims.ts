import { emailLinkHtml } from '@/lib/siteUrl'
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendPushToUsers, sendPushToAdmins } from '@/lib/push'
import { sendEmailToIds } from '@/lib/email'
import { getStandings, type PoolerStanding } from '@/lib/standings'
import { getTodayET, addDaysToDate } from '@/lib/daily-recap'
import { localMidnightUTC } from '@/lib/dateRanges'
import { DEFAULT_WAIVER_CLAIM_DAYS } from '@/lib/waiverSettings'

import { waiverCompletionExpiresAt, WAIVER_COMPLETION_DAYS } from '@/lib/waiverDeadline'
import { formatEndOfDayDeadline } from '@/lib/deadlineFormat'

// Délai laissé au gagnant pour compléter lui-même sa transaction (voir resolveExpiredAwardedClaims
// plus bas) : jusqu'à 23 h 59 ET le deuxième jour après l'attribution (David, 2026-12-27 —
// remplace le délai roulant de 48 h), calculé par waiverCompletionExpiresAt().

// Lien cliquable dans les courriels/push de ballotage (David, 2026-09-21) — même patron que
// babillard/planification (`process.env.NEXT_PUBLIC_SITE_URL`, absolu requis pour un
// courriel). `?tab=ballotage` pré-sélectionne l'onglet Ballotage de Gestion d'effectifs
// (`GestionEffectifsManager.tsx`, `initialTab`) ; les notifications "tu as gagné" pointent
// plutôt vers l'onglet Mouvements (défaut, pas de query param) où se trouve le bandeau à agir.
const BALLOTAGE_TAB_PATH = '/gestion-effectifs?tab=ballotage'
const MOUVEMENTS_PATH = '/gestion-effectifs'
const ADMIN_TRANSACTIONS_PATH = '/admin/transactions'

// Ballotage en cours de saison — file de réclamation par priorité quand un pooler libère un
// joueur (saison démarrée seulement, voir CLAUDE.md section 6). Pas d'import depuis
// admin/transactions/actions.ts ici délibérément : ce fichier-là importera
// createWaiverClaimForRelease pour brancher la création sur son propre chemin de libération
// ('release' dans applyTransactionItems) — un import dans l'autre sens créerait un cycle.
// La résolution (signature du joueur au gagnant) est donc écrite directement ici plutôt que
// réutiliser applyTransactionItems, en dupliquant le strict minimum de sa logique 'sign'.

// Avant le 1er novembre de l'année de début de saison, le classement réel n'a pas encore de
// sens (peu ou pas de matchs joués) — David, 2026-09-21. Bascule à minuit heure de l'Est
// (2026-10-30 — avant, minuit UTC, soit 20 h la veille).
function isBeforeNovemberFirst(season: string): boolean {
  const startYear = parseInt(season.split('-')[0], 10)
  return Date.now() < localMidnightUTC(`${startYear}-11-01`).getTime()
}

// Ordre de priorité du ballotage (David, 2026-09-21) — avant le 1er novembre, utilise
// `pool_seasons.presaison_draft_order` (même ordre, même convention "pire en premier", déjà
// utilisé pour le repêchage des recrues et des agents libres, déjà ajustable manuellement via
// l'éditeur d'ordre existant — DraftOrderEditor.tsx) plutôt que le classement réel de la saison
// en cours, qui n'a pas encore de sens en tout début de saison (buildStandings() retournerait
// un tableau vide tant qu'aucun match n'est joué). À partir du 1er novembre, le classement réel
// prévaut ; s'il est encore indisponible à ce moment-là (cas limite), on retombe sur
// presaison_draft_order plutôt que de bloquer complètement le ballotage.
async function computeWaiverPriority(
  admin: ReturnType<typeof createAdminClient>,
  saisonId: number,
  season: string,
  presaisonDraftOrder: string[] | null,
): Promise<string[] | null> {
  if (isBeforeNovemberFirst(season) && presaisonDraftOrder && presaisonDraftOrder.length > 0) {
    return presaisonDraftOrder
  }
  const standings = await getStandings(saisonId)
  if (standings.length > 0) return orderWorstFirst(standings, presaisonDraftOrder ?? [])
  return presaisonDraftOrder && presaisonDraftOrder.length > 0 ? presaisonDraftOrder : null
}

// Égalité de points (David, 2026-10-30) : la plus faible moyenne de points par match (matchs
// joués comme actif) passe devant, puis l'ordre pré-saison — jamais l'ordre alphabétique.
export function orderWorstFirst(standings: PoolerStanding[], presaisonDraftOrder: string[]): string[] {
  const ppg = (s: PoolerStanding) => {
    const games = s.players.reduce((n, p) => n + p.gamesPlayed, 0)
    return games > 0 ? s.totalPoints / games : 0
  }
  const presaisonRank = (id: string) => {
    const i = presaisonDraftOrder.indexOf(id)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  return [...standings]
    .sort((a, b) => a.totalPoints - b.totalPoints || ppg(a) - ppg(b) || presaisonRank(a.poolerId) - presaisonRank(b.poolerId))
    .map(s => s.poolerId)
}

// Fenêtre de réclamation par jour civil (heure de l'Est), pas par nombre d'heures fixe (David,
// 2026-09-21) — un joueur libéré n'importe quand un jour J reste réclamable jusqu'à 23h59 ET
// du jour J+`days` (ex: libéré lundi, `days=2` → réclamable jusqu'à mercredi 23h59, attribué le
// jeudi), plutôt qu'un délai roulant en heures dont l'heure limite exacte dépend de l'heure de
// la libération — plus simple à retenir pour les poolers. `deadlineDay` (dernier jour où on peut
// réclamer) sert à l'affichage humain ; `expiresAt` est le début du jour SUIVANT (minuit ET),
// le moment exact où resolveExpiredWaiverClaims() peut résoudre le claim.
function computeWaiverWindow(days: number): { deadlineDay: string; expiresAt: Date } {
  const releaseDay = getTodayET()
  const deadlineDay = addDaysToDate(releaseDay, days)
  const resolvableDay = addDaysToDate(deadlineDay, 1)
  return { deadlineDay, expiresAt: localMidnightUTC(resolvableDay) }
}

async function playerLabel(admin: ReturnType<typeof createAdminClient>, playerId: number): Promise<string> {
  const { data } = await admin.from('players').select('first_name, last_name').eq('id', playerId).single()
  return data ? `${data.last_name}, ${data.first_name}` : `joueur #${playerId}`
}

function linkHtml(path: string): string {
  return emailLinkHtml(path)
}

async function notifyAllPoolersExcept(excludePoolerId: string | null, title: string, body: string, subject: string, html: string, path: string) {
  const admin = createAdminClient()
  const { data: poolers } = await admin.from('poolers').select('id')
  const ids = (poolers ?? []).map(p => p.id).filter(id => id !== excludePoolerId)
  if (ids.length === 0) return
  after(() => Promise.all([
    sendPushToUsers(ids, { title, body, url: path }).catch(() => {}),
    sendEmailToIds(ids, { subject, html: `${html}${linkHtml(path)}` }).catch(() => {}),
  ]))
}

// Appelé depuis les deux chemins de libération existants (gestion-effectifs/actions.ts,
// admin/transactions/actions.ts) après que la libération soit appliquée avec succès. No-op si
// la saison n'est pas démarrée (ménage pré-saison, hors scope du ballotage — David, 2026-09-15).
export async function createWaiverClaimForRelease(saisonId: number, playerId: number, releasedByPoolerId: string) {
  const admin = createAdminClient()

  const { data: saison } = await admin.from('pool_seasons').select('season, season_started, presaison_draft_order').eq('id', saisonId).single()
  if (!saison?.season_started) return

  const [prioritySnapshot, { data: settings }, { data: releaser }] = await Promise.all([
    computeWaiverPriority(admin, saisonId, saison.season, saison.presaison_draft_order),
    admin.from('app_settings').select('waiver_claim_days').eq('id', 1).maybeSingle(),
    admin.from('poolers').select('name').eq('id', releasedByPoolerId).single(),
  ])
  if (!prioritySnapshot) return // ni classement réel ni ordre pré-saison disponible — pas de ballotage possible sans ordre de priorité

  const windowDays = settings?.waiver_claim_days ?? DEFAULT_WAIVER_CLAIM_DAYS
  const now = new Date()
  const { deadlineDay, expiresAt } = computeWaiverWindow(windowDays)

  const { error } = await admin.from('waiver_claims').insert({
    pool_season_id: saisonId,
    player_id: playerId,
    released_by_pooler_id: releasedByPoolerId,
    released_at: now.toISOString(),
    priority_snapshot: prioritySnapshot,
    window_days: windowDays,
    window_hours: windowDays * 24, // legacy, conservé pour compat — plus utilisé pour le calcul
    expires_at: expiresAt.toISOString(),
    status: 'open',
  })
  if (error) {
    console.error('createWaiverClaimForRelease: échec insertion —', error)
    return
  }

  const label = await playerLabel(admin, playerId)
  const deadline = `${new Date(`${deadlineDay}T12:00:00Z`).toLocaleDateString('fr-CA', { dateStyle: 'medium', timeZone: 'America/Toronto' })} 23 h 59`
  await notifyAllPoolersExcept(
    releasedByPoolerId,
    'Cap Crunch — Ballotage',
    `${label} a été libéré par ${releaser?.name ?? 'un pooler'} — réclamable jusqu'au ${deadline}.`,
    'Cap Crunch — Ballotage',
    `<p><strong>${label}</strong> a été libéré par ${releaser?.name ?? 'un pooler'}.</p>
     <p>Réclamable jusqu'au ${deadline} dans l'onglet Ballotage de Gestion d'effectifs.</p>`,
    BALLOTAGE_TAB_PATH,
  )
}

// Notification anticipée "tu vas gagner" (David, 2026-09-21) — appelée après chaque réclamation
// ET chaque refus (le refus n'est pas le seul déclencheur possible : le pooler le plus
// prioritaire de toute la liste est déjà garanti dès sa propre réclamation, sans attendre un
// refus de qui que ce soit). Pas de tâche planifiée — le déclencheur naturel est l'action
// elle-même (réclamer/refuser), cohérent avec le reste de ce fichier (résolution paresseuse).
// "Garanti" = tous les poolers plus prioritaires que le réclamant en tête ont explicitement
// refusé (silence ≠ refus : un pooler qui n'a pas encore répondu pourrait encore réclamer plus
// tard, donc pas de garantie possible tant qu'il n'a pas agi). `guaranteed_notified_at` évite
// de renotifier deux fois le même réclamant pour le même claim.
export async function checkGuaranteedWaiverWinner(waiverClaimId: number) {
  const admin = createAdminClient()

  const { data: claim } = await admin
    .from('waiver_claims')
    .select('id, player_id, status, priority_snapshot')
    .eq('id', waiverClaimId)
    .single()
  if (!claim || claim.status !== 'open') return

  const { data: requests } = await admin
    .from('waiver_claim_requests')
    .select('pooler_id, status, guaranteed_notified_at')
    .eq('waiver_claim_id', waiverClaimId)
  const claimedIds = new Set((requests ?? []).filter(r => r.status === 'claimed').map(r => r.pooler_id))
  const refusedIds = new Set((requests ?? []).filter(r => r.status === 'refused').map(r => r.pooler_id))

  const priority: string[] = claim.priority_snapshot
  const leaderId = priority.find(id => claimedIds.has(id))
  if (!leaderId) return // personne n'a encore réclamé — rien à garantir

  const leaderIndex = priority.indexOf(leaderId)
  const allAboveRefused = priority.slice(0, leaderIndex).every(id => refusedIds.has(id))
  if (!allAboveRefused) return

  const leaderRequest = (requests ?? []).find(r => r.pooler_id === leaderId && r.status === 'claimed')
  if (leaderRequest?.guaranteed_notified_at) return // déjà notifié pour ce claim

  await admin.from('waiver_claim_requests')
    .update({ guaranteed_notified_at: new Date().toISOString() })
    .eq('waiver_claim_id', waiverClaimId).eq('pooler_id', leaderId)

  const label = await playerLabel(admin, claim.player_id)
  after(() => Promise.all([
    sendPushToUsers([leaderId], {
      title: 'Cap Crunch — Ballotage',
      body: `Tout le monde devant toi a refusé ${label} — tu vas l'obtenir à la fin du délai.`,
      url: BALLOTAGE_TAB_PATH,
    }).catch(() => {}),
    sendEmailToIds([leaderId], {
      subject: 'Cap Crunch — Ballotage (résultat garanti)',
      html: `<p>Tout le monde devant toi au classement de priorité a refusé <strong>${label}</strong> — tu vas l'obtenir à la fin du délai de réclamation, même si quelqu'un d'autre le réclame encore après toi.</p>${linkHtml(BALLOTAGE_TAB_PATH)}`,
    }).catch(() => {}),
  ]))
}

// Résout les claims dont la fenêtre est expirée — appelé paresseusement au chargement de
// l'onglet Ballotage (même patron que syncExpiredRookieProtection, admin/presaison/actions.ts) :
// pas de tâche planifiée, la résolution se fait au premier chargement de page qui suit
// l'expiration.
//
// David, 2026-09-21 — ne signe plus le gagnant automatiquement (l'ancien ajout direct en
// réserviste pouvait dépasser son cap et finir 'blocked', obligeant l'admin à intervenir à
// chaque fois). Le claim passe plutôt à 'awarded' : le gagnant est notifié et complète lui-même
// sa transaction depuis Gestion d'effectifs (bouton "Ballotage" pré-rempli, voir
// gestion-effectifs/actions.ts addNewPlayer/getAwardedWaiverClaimsAction) — soumise comme
// n'importe quel lot, donc revalidée par validateRosterLimits à ce moment-là, ce qui force le
// pooler à ajouter lui-même une libération si besoin plutôt que de bloquer l'admin.
export async function resolveExpiredWaiverClaims(saisonId: number) {
  const admin = createAdminClient()

  const { data: expired } = await admin
    .from('waiver_claims')
    .select('id, player_id, released_by_pooler_id, priority_snapshot')
    .eq('pool_season_id', saisonId)
    .eq('status', 'open')
    .lte('expires_at', new Date().toISOString())
  if (!expired || expired.length === 0) return

  for (const claim of expired as { id: number; player_id: number; released_by_pooler_id: string; priority_snapshot: string[] }[]) {
    // status='claimed' seulement (David, 2026-09-21) — un refus explicite (bouton "Refuser",
    // voir checkGuaranteedWaiverWinner plus bas) ne doit jamais compter comme une réclamation.
    const { data: requests } = await admin
      .from('waiver_claim_requests')
      .select('pooler_id')
      .eq('waiver_claim_id', claim.id)
      .eq('status', 'claimed')

    if (!requests || requests.length === 0) {
      await admin.from('waiver_claims').update({ status: 'resolved_unclaimed', resolved_at: new Date().toISOString() }).eq('id', claim.id).eq('status', 'open')
      continue
    }

    const requesterIds = new Set(requests.map(r => r.pooler_id))
    const winnerId = claim.priority_snapshot.find(id => requesterIds.has(id)) ?? requests[0].pooler_id
    const now = new Date().toISOString()

    // Conditionnelle (2026-10-16) : la résolution part aussi de l'accueil (lib/deadlineSync.ts),
    // deux exécutions simultanées ne doivent ni attribuer ni notifier deux fois.
    const { data: updated } = await admin.from('waiver_claims').update({
      status: 'awarded', awarded_to_pooler_id: winnerId, awarded_at: now,
    }).eq('id', claim.id).eq('status', 'open').select('id')
    if (!updated || updated.length === 0) continue

    const label = await playerLabel(admin, claim.player_id)
    // Résumé aux admins (David, 2026-10-25) : seul moment où l'admin apprend qui a réclamé — un
    // admin est aussi pooler, rien ne lui est révélé avant la fin du délai (David, 2026-10-26).
    const { data: names } = await admin.from('poolers').select('id, name').in('id', [...requesterIds])
    const nameOf = new Map((names ?? []).map(p => [p.id as string, p.name as string]))
    const claimants = claim.priority_snapshot.filter(id => requesterIds.has(id)).map(id => nameOf.get(id) ?? '?')
    after(() => sendPushToAdmins({
      title: 'Cap Crunch — Ballotage terminé',
      body: `${label} : attribué à ${nameOf.get(winnerId) ?? '?'} (réclamé par ${claimants.join(', ')}).`,
      url: BALLOTAGE_TAB_PATH,
    }).catch(() => {}))
    notifyWaiverWinner(winnerId, label, now)
  }
}

function notifyWaiverWinner(winnerId: string, label: string, awardedAt: string) {
  const deadline = formatEndOfDayDeadline(waiverCompletionExpiresAt(awardedAt))
  after(() => Promise.all([
    sendPushToUsers([winnerId], {
      title: 'Cap Crunch — Ballotage',
      body: `Tu as remporté le ballotage pour ${label} — complète ta transaction dans Gestion d'effectifs d'ici le ${deadline}.`,
      url: MOUVEMENTS_PATH,
    }).catch(() => {}),
    sendEmailToIds([winnerId], {
      subject: 'Cap Crunch — Ballotage remporté',
      html: `<p>Tu as remporté le ballotage pour <strong>${label}</strong>.</p>
             <p>Rends-toi dans Gestion d'effectifs (onglet Mouvements) pour l'ajouter à ton alignement — un bandeau t'y attend avec le joueur déjà sélectionné. Ajoute au besoin une libération pour rester conforme.</p>
             <p><strong>Date limite : le ${deadline} (heure de l'Est).</strong> Ensuite, l'admin devra intervenir manuellement.</p>${linkHtml(MOUVEMENTS_PATH)}`,
    }).catch(() => {}),
  ]))
}

// Renoncer à un ballotage remporté (David, 2026-10-30 — demande d'un pooler) : permis au gagnant
// tant qu'il n'a pas ajouté le joueur et que son délai n'est pas écoulé (ensuite, l'admin
// tranche). Le joueur passe au réclamant suivant dans la priorité figée à la libération, avec
// son propre délai ; s'il n'y en a plus, il redevient un agent libre. Sa réclamation passe à
// 'refused' : elle ne compte plus si le suivant renonce à son tour.
export async function renounceAwardedWaiverClaim(saisonId: number, waiverClaimId: number, poolerId: string): Promise<{ error?: string }> {
  const admin = createAdminClient()
  const { data: claim } = await admin
    .from('waiver_claims')
    .select('id, pool_season_id, status, player_id, awarded_to_pooler_id, awarded_at, priority_snapshot')
    .eq('id', waiverClaimId)
    .single()
  if (!claim || claim.pool_season_id !== saisonId) return { error: 'Ballotage introuvable.' }
  if (claim.status !== 'awarded' || claim.awarded_to_pooler_id !== poolerId) return { error: "Ce ballotage ne t'est pas attribué." }
  if (!claim.awarded_at || Date.now() >= waiverCompletionExpiresAt(claim.awarded_at).getTime()) {
    return { error: "Le délai pour compléter est écoulé : c'est maintenant l'admin qui décide." }
  }

  const { data: requests } = await admin
    .from('waiver_claim_requests')
    .select('pooler_id')
    .eq('waiver_claim_id', waiverClaimId)
    .eq('status', 'claimed')
  const remaining = new Set((requests ?? []).map(r => r.pooler_id as string).filter(id => id !== poolerId))
  const nextId = (claim.priority_snapshot as string[]).find(id => remaining.has(id)) ?? null
  const now = new Date().toISOString()

  // Conditionnelle : un double clic ne doit pas sauter deux réclamants.
  const { data: updated } = await admin.from('waiver_claims').update(nextId
    ? { awarded_to_pooler_id: nextId, awarded_at: now, completion_reminder_sent_at: null }
    : { status: 'resolved_unclaimed', awarded_to_pooler_id: null, awarded_at: null, resolved_at: now },
  ).eq('id', waiverClaimId).eq('status', 'awarded').eq('awarded_to_pooler_id', poolerId).select('id')
  if (!updated || updated.length === 0) return { error: 'Ce ballotage a déjà changé — recharge la page.' }

  await admin.from('waiver_claim_requests')
    .update({ status: 'refused' })
    .eq('waiver_claim_id', waiverClaimId).eq('pooler_id', poolerId)

  const label = await playerLabel(admin, claim.player_id)
  const ids = nextId ? [poolerId, nextId] : [poolerId]
  const { data: names } = await admin.from('poolers').select('id, name').in('id', ids)
  const nameOf = new Map((names ?? []).map(p => [p.id as string, p.name as string]))
  const outcome = nextId ? `attribué à ${nameOf.get(nextId) ?? '?'}` : 'redevenu agent libre'
  after(() => sendPushToAdmins({
    title: 'Cap Crunch — Ballotage',
    body: `${nameOf.get(poolerId) ?? '?'} a renoncé à ${label} : ${outcome}.`,
    url: BALLOTAGE_TAB_PATH,
  }).catch(() => {}))
  if (nextId) notifyWaiverWinner(nextId, label, now)
  return {}
}

// Filet de sécurité (David, 2026-09-21) — si le gagnant n'a pas complété sa transaction dans le
// délai (waiverCompletionExpiresAt), le claim passe 'blocked' pour que l'admin le traite
// manuellement via /admin/transactions, même philosophie que cap_signing_watch. Appelé
// paresseusement au chargement de l'onglet Ballotage, comme resolveExpiredWaiverClaims.
/** Ballotage complété à la main par l'admin (David, 2026-12-04, cas Crevier/Vincent) : une
 * signature dans /admin/transactions du joueur au pooler qui l'a remporté ferme la réclamation
 * (`awarded` ou `blocked`), comme le bandeau de Gestion d'effectifs. */
export async function completeWaiverClaimBySigning(saisonId: number, playerId: number, poolerId: string) {
  const admin = createAdminClient()
  await admin.from('waiver_claims')
    .update({ status: 'resolved_claimed', resolved_at: new Date().toISOString() })
    .eq('pool_season_id', saisonId)
    .eq('player_id', playerId)
    .eq('awarded_to_pooler_id', poolerId)
    .in('status', ['awarded', 'blocked'])
}

export async function resolveExpiredAwardedClaims(saisonId: number) {
  const admin = createAdminClient()
  // Borne de lecture : un claim attribué il y a moins de WAIVER_COMPLETION_DAYS jours ne peut pas
  // être échu ; la fin exacte (23 h 59 du dernier jour) est vérifiée ensuite, claim par claim.
  const cutoff = new Date(Date.now() - WAIVER_COMPLETION_DAYS * 86_400_000).toISOString()
  const { data: candidates } = await admin
    .from('waiver_claims')
    .select('id, awarded_at')
    .eq('pool_season_id', saisonId)
    .eq('status', 'awarded')
    .lte('awarded_at', cutoff)
  const stale = (candidates ?? []).filter(c =>
    c.awarded_at && Date.now() >= waiverCompletionExpiresAt(c.awarded_at as string).getTime())
  if (stale.length === 0) return

  const { data: blocked } = await admin.from('waiver_claims').update({
    status: 'blocked',
    error_message: "Le gagnant n'a pas complété sa transaction dans le délai — à traiter manuellement.",
  }).in('id', stale.map(c => c.id)).eq('status', 'awarded')
    .select('id, player_id, winner:poolers!awarded_to_pooler_id (name)')
  if (!blocked || blocked.length === 0) return

  // Avis aux admins (2026-10-16) : un ballotage bloqué attend une intervention manuelle.
  const adminIds = await loadAdminIds(admin)
  for (const b of blocked as unknown as { player_id: number; winner: { name: string } | null }[]) {
    const label = await playerLabel(admin, b.player_id)
    const body = `${b.winner?.name ?? 'Le gagnant'} n'a pas complété le ballotage de ${label} dans le délai — à traiter manuellement.`
    after(() => Promise.all([
      sendPushToAdmins({ title: 'Cap Crunch — Ballotage bloqué', body, url: ADMIN_TRANSACTIONS_PATH }).catch(() => {}),
      sendEmailToIds(adminIds, { subject: 'Cap Crunch — Ballotage bloqué', html: `<p>${body}</p>${linkHtml(ADMIN_TRANSACTIONS_PATH)}` }).catch(() => {}),
    ]))
  }
}

async function loadAdminIds(admin: ReturnType<typeof createAdminClient>): Promise<string[]> {
  const { data } = await admin.from('poolers').select('id').eq('is_admin', true)
  return (data ?? []).map(p => p.id as string)
}

// Rappels avant les dates limites du ballotage (David, 2026-10-16) — lancés par
// lib/deadlineSync.ts. Chaque rappel n'est envoyé qu'une fois : la colonne est posée par une mise
// à jour conditionnelle avant l'envoi. Colonnes absentes (migration deadline_reminders.sql pas
// encore roulée) → la lecture échoue, aucun rappel.
const LAST_DAY_REMINDER_HOURS = 16       // ~8 h, heure de l'Est, le dernier jour réclamable
const MIN_HOURS_AFTER_RELEASE = 6        // pas de rappel juste après l'avis de libération

export async function sendWaiverReminders(saisonId: number) {
  const admin = createAdminClient()
  const now = Date.now()

  // 1. Dernier jour pour réclamer : seulement les poolers qui n'ont ni réclamé ni refusé.
  const { data: open } = await admin
    .from('waiver_claims')
    .select('id, player_id, released_by_pooler_id, released_at, expires_at')
    .eq('pool_season_id', saisonId)
    .eq('status', 'open')
    .is('reminder_sent_at', null)
  for (const c of open ?? []) {
    const expiresMs = new Date(c.expires_at).getTime()
    if (expiresMs <= now || expiresMs - now > LAST_DAY_REMINDER_HOURS * 3_600_000) continue
    if (c.released_at && now - new Date(c.released_at).getTime() < MIN_HOURS_AFTER_RELEASE * 3_600_000) continue
    const { data: marked } = await admin.from('waiver_claims')
      .update({ reminder_sent_at: new Date().toISOString() })
      .eq('id', c.id).is('reminder_sent_at', null).select('id')
    if (!marked || marked.length === 0) continue

    const [{ data: poolers }, { data: answered }] = await Promise.all([
      admin.from('poolers').select('id'),
      admin.from('waiver_claim_requests').select('pooler_id').eq('waiver_claim_id', c.id),
    ])
    const done = new Set((answered ?? []).map(r => r.pooler_id))
    const ids = (poolers ?? []).map(p => p.id as string).filter(id => id !== c.released_by_pooler_id && !done.has(id))
    if (ids.length === 0) continue
    const label = await playerLabel(admin, c.player_id)
    after(() => Promise.all([
      sendPushToUsers(ids, {
        title: 'Cap Crunch — Ballotage, dernier jour',
        body: `Dernier jour pour réclamer ou refuser ${label} (jusqu'à 23 h 59).`,
        url: BALLOTAGE_TAB_PATH,
      }).catch(() => {}),
      sendEmailToIds(ids, {
        subject: 'Cap Crunch — Ballotage, dernier jour',
        html: `<p>C'est le dernier jour pour réclamer ou refuser <strong>${label}</strong> au ballotage (jusqu'à 23 h 59, heure de l'Est).</p>${linkHtml(BALLOTAGE_TAB_PATH)}`,
      }).catch(() => {}),
    ]))
  }

  // 2. Ballotage remporté, pas encore complété : rappel le dernier jour (vers 8 h ET, comme le
  // rappel 1), jusqu'à 23 h 59 (David, 2026-12-27 — remplace « 24 h avant la fin des 48 h »).
  const { data: awarded } = await admin
    .from('waiver_claims')
    .select('id, player_id, awarded_to_pooler_id, awarded_at')
    .eq('pool_season_id', saisonId)
    .eq('status', 'awarded')
    .is('completion_reminder_sent_at', null)
  for (const c of awarded ?? []) {
    if (!c.awarded_to_pooler_id || !c.awarded_at) continue
    const expiresAt = waiverCompletionExpiresAt(c.awarded_at as string)
    const expiresMs = expiresAt.getTime()
    if (expiresMs <= now || expiresMs - now > LAST_DAY_REMINDER_HOURS * 3_600_000) continue
    const deadline = formatEndOfDayDeadline(expiresAt)
    const { data: marked } = await admin.from('waiver_claims')
      .update({ completion_reminder_sent_at: new Date().toISOString() })
      .eq('id', c.id).eq('status', 'awarded').is('completion_reminder_sent_at', null).select('id')
    if (!marked || marked.length === 0) continue
    const label = await playerLabel(admin, c.player_id)
    const winnerId = c.awarded_to_pooler_id as string
    after(() => Promise.all([
      sendPushToUsers([winnerId], {
        title: 'Cap Crunch — Ballotage à compléter',
        body: `Dernier jour pour ajouter ${label} à ton alignement : jusqu'au ${deadline}, sinon l'admin devra intervenir.`,
        url: MOUVEMENTS_PATH,
      }).catch(() => {}),
      sendEmailToIds([winnerId], {
        subject: 'Cap Crunch — Ballotage à compléter',
        html: `<p>Tu as remporté <strong>${label}</strong> au ballotage, mais la transaction n'est pas encore complétée. C'est le dernier jour pour l'ajouter dans Gestion d'effectifs (onglet Mouvements) : <strong>jusqu'au ${deadline} (heure de l'Est)</strong>, sinon l'admin devra intervenir.</p>${linkHtml(MOUVEMENTS_PATH)}`,
      }).catch(() => {}),
    ]))
  }
}

// Garde-fou contre une signature normale d'un joueur présentement au ballotage (David,
// 2026-09-21) — 'open' (réclamation en cours) et 'awarded' (gagné, en attente que le gagnant
// complète sa transaction) sont tous deux exclus : le joueur n'est un agent libre normal que
// s'il n'a jamais été réclamé ou une fois le claim résolu/expiré.
export async function isPlayerUnderActiveWaiverClaim(
  admin: ReturnType<typeof createAdminClient>, saisonId: number, playerId: number,
): Promise<boolean> {
  const { data } = await admin
    .from('waiver_claims')
    .select('id')
    .eq('pool_season_id', saisonId)
    .eq('player_id', playerId)
    .in('status', ['open', 'awarded'])
    .maybeSingle()
  return !!data
}
