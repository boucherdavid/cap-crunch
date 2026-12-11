'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { fetchScheduledMovesMaxDays } from '@/lib/scheduledMoves'

const MIN_DAYS = 1
const MAX_DAYS = 30

export async function getScheduledMovesMaxDaysAction(): Promise<number> {
  return fetchScheduledMovesMaxDays()
}

export async function updateScheduledMovesMaxDaysAction(days: number): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Non authentifié.' }
  const { data: me } = await supabase.from('poolers').select('is_admin').eq('id', user.id).single()
  if (!me?.is_admin) return { error: 'Accès refusé.' }
  if (!Number.isInteger(days) || days < MIN_DAYS || days > MAX_DAYS) {
    return { error: `L'horizon doit être un nombre entier de jours entre ${MIN_DAYS} et ${MAX_DAYS}.` }
  }
  const { error } = await supabase.from('app_settings').update({ scheduled_moves_max_days: days }).eq('id', 1)
  if (error) return { error: error.message }
  revalidatePath('/aide')
  return {}
}
