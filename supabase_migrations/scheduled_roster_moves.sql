-- Changements programmés (David, 2026-12-11) : un pooler (ou l'admin) programme un lot de
-- changements de statut actif ↔ réserviste pour une date à venir. Appliqué ce jour-là à 8 h ET
-- (avant les matchs) par la tâche de nuit ou au premier chargement de l'app, avec les mêmes règles
-- qu'une soumission de Gestion d'effectifs. Annulable jusqu'à la veille ; annulé automatiquement
-- si un mouvement immédiat touche un de ses joueurs. Voir app/lib/scheduledMoves.ts.
--
-- Privée : RLS activée sans politique — accès par le client admin seulement, filtré dans le code
-- (le pooler concerné et les admins).
--
-- À exécuter une fois dans le SQL Editor de Supabase (staging, puis prod) AVANT de pousser le code.

CREATE TABLE IF NOT EXISTS scheduled_roster_moves (
  id SERIAL PRIMARY KEY,
  pool_season_id INTEGER NOT NULL,
  pooler_id UUID NOT NULL,
  effective_date DATE NOT NULL,
  -- [{ entryId, playerId, oldType, newType }] — entryId = pooler_rosters.id
  items JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'applying', 'applied', 'cancelled', 'failed')),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  result_message TEXT
);

-- Un seul lot en attente par pooler et par date.
CREATE UNIQUE INDEX IF NOT EXISTS idx_scheduled_roster_moves_pending_unique
  ON scheduled_roster_moves (pool_season_id, pooler_id, effective_date)
  WHERE status = 'pending';

-- Lots à appliquer (tâche de nuit, rattrapage).
CREATE INDEX IF NOT EXISTS idx_scheduled_roster_moves_due
  ON scheduled_roster_moves (effective_date)
  WHERE status = 'pending';

-- Lots d'un pooler (Gestion d'effectifs).
CREATE INDEX IF NOT EXISTS idx_scheduled_roster_moves_pooler
  ON scheduled_roster_moves (pooler_id, pool_season_id);

ALTER TABLE scheduled_roster_moves ENABLE ROW LEVEL SECURITY;

-- Horizon maximal de programmation, en jours (Configuration → Général).
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS scheduled_moves_max_days INTEGER NOT NULL DEFAULT 7;
