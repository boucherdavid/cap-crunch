'use server'

// Changements programmés (David, 2026-12-11) — Server Actions de Gestion d'effectifs. La logique
// est dans lib/scheduledMoves.ts.
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import type { BatchActionInput } from './actions'
import {
  addDaysISO, fetchScheduledMovesMaxDays, formatScheduledDay, itemsFromActions, listScheduledMoves,
  todayET, validateSchedule, type ScheduledMoveView,
} from '@/lib/scheduledMoves'

async function currentUser(): Promise<{ id: string; isAdmin: boolean } | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: me } = await supabase.from('poolers').select('is_admin').eq('id', user.id).single()
  return { id: user.id, isAdmin: !!me?.is_admin }
}

export type ScheduleWindow = { minDate: string; maxDate: string; maxDays: number }

export async function getScheduleWindowAction(): Promise<ScheduleWindow> {
  const maxDays = await fetchScheduledMovesMaxDays()
  const today = todayET()
  return { minDate: addDaysISO(today, 1), maxDate: addDaysISO(today, maxDays), maxDays }
}

export async function listScheduledMovesAction(poolerId: string, saisonId: number): Promise<ScheduledMoveView[]> {
  const me = await currentUser()
  if (!me || (!me.isAdmin && me.id !== poolerId)) return []
  return listScheduledMoves({ poolerId, saisonId })
}

export async function scheduleMovesAction(input: {
  poolerId: string
  saisonId: number
  effectiveDate: string
  actions: BatchActionInput[]
  /** Modification d'un lot en attente (David, 2026-12-27) : la ligne est mise à jour en place,
   * l'original reste intact si la validation échoue. */
  replaceId?: number
}): Promise<{ error?: string; success?: string }> {
  const me = await currentUser()
  if (!me) return { error: 'Non authentifié' }
  if (!me.isAdmin && me.id !== input.poolerId) return { error: 'Non autorisé' }

  const wanted = itemsFromActions(input.actions)
  if (!wanted) return { error: 'Seuls les changements de statut (actif, réserviste, banque de recrues) peuvent être programmés.' }

  const db = createAdminClient()
  const { data: saison } = await db.from('pool_seasons')
    .select('season_started, gestion_effectifs_ouvert').eq('id', input.saisonId).single()
  if (!saison?.season_started) return { error: "La saison n'a pas encore démarré." }
  if (!me.isAdmin && !(saison.gestion_effectifs_ouvert ?? true)) return { error: "L'outil est temporairement fermé." }

  const window = await getScheduleWindowAction()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate) || input.effectiveDate < window.minDate || input.effectiveDate > window.maxDate) {
    return { error: `Choisis une date entre demain et dans ${window.maxDays} jours.` }
  }

  if (input.replaceId) {
    const { data: lot } = await db.from('scheduled_roster_moves')
      .select('pooler_id, pool_season_id, effective_date, status').eq('id', input.replaceId).maybeSingle()
    if (!lot || lot.pooler_id !== input.poolerId || lot.pool_season_id !== input.saisonId) return { error: 'Changement introuvable.' }
    if (lot.status !== 'pending') return { error: 'Ce changement n\'est plus en attente : il ne peut plus être modifié.' }
    if (lot.effective_date <= todayET()) return { error: 'Trop tard pour modifier : la date du changement est arrivée.' }
  }

  const check = await validateSchedule({
    db, poolerId: input.poolerId, saisonId: input.saisonId, effectiveDate: input.effectiveDate,
    wanted, isAdmin: me.isAdmin, excludeId: input.replaceId,
  })
  if (check.error || !check.items) return { error: check.error ?? 'Validation impossible.' }

  if (input.replaceId) {
    const { data: done, error: upErr } = await db.from('scheduled_roster_moves')
      .update({ effective_date: input.effectiveDate, items: check.items })
      .eq('id', input.replaceId).eq('status', 'pending').gt('effective_date', todayET())
      .select('id')
    if (upErr) {
      if (upErr.code === '23505') return { error: 'Il y a déjà un autre changement programmé pour cette date : annule-le d\'abord.' }
      return { error: upErr.message }
    }
    if (!done || done.length === 0) return { error: 'Ce changement n\'est plus en attente : il ne peut plus être modifié.' }
    revalidatePath('/gestion-effectifs')
    return { success: `Changement du ${formatScheduledDay(input.effectiveDate)} modifié.` }
  }

  const { error } = await db.from('scheduled_roster_moves').insert({
    pool_season_id: input.saisonId,
    pooler_id: input.poolerId,
    effective_date: input.effectiveDate,
    items: check.items,
    created_by: me.id,
  })
  if (error) {
    if (error.code === '23505') return { error: 'Il y a déjà un changement programmé pour cette date : annule-le d\'abord.' }
    return { error: error.message }
  }
  revalidatePath('/gestion-effectifs')
  return { success: `Changement programmé pour le ${formatScheduledDay(input.effectiveDate)}, avant les matchs.` }
}

export async function cancelScheduledMoveAction(id: number): Promise<{ error?: string }> {
  const me = await currentUser()
  if (!me) return { error: 'Non authentifié' }
  const db = createAdminClient()
  const { data: lot } = await db.from('scheduled_roster_moves')
    .select('pooler_id, effective_date, status').eq('id', id).maybeSingle()
  if (!lot || (!me.isAdmin && lot.pooler_id !== me.id)) return { error: 'Changement introuvable.' }
  if (lot.status !== 'pending') return { error: 'Ce changement n\'est plus en attente.' }
  // Annulable jusqu'à la veille : le jour venu, il s'applique avant les matchs.
  if (lot.effective_date <= todayET()) return { error: 'Trop tard pour annuler : la date du changement est arrivée.' }
  const { data: done } = await db.from('scheduled_roster_moves')
    .update({ status: 'cancelled', resolved_at: new Date().toISOString(), result_message: 'Annulé.' })
    .eq('id', id).eq('status', 'pending').select('id')
  if (!done || done.length === 0) return { error: 'Ce changement n\'est plus en attente.' }
  revalidatePath('/gestion-effectifs')
  return {}
}
