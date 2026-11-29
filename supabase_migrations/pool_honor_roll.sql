-- Migration : tableau d'honneur du pool — David, 2026-11-29
--
-- pool_honor_roll : position finale de chaque pooler, par saison (« 2025-26 »).
--   Saisons 2011-12 à 2025-26 : importées de Marqueur.com (les 3 premiers seulement,
--   python_script/import_honor_roll.py). À partir de 2026-27 : les 8 positions, enregistrées par
--   l'admin depuis /tableau-honneur (« Enregistrer le classement final »), avec les points.
--   pooler_name garde le nom tel quel ; pooler_id le relie à un compte quand on le connaît.
--
-- pool_honor_baseline : bilan de Marqueur (saisons jouées, nombre de 1re à 5e places) jusqu'à
--   through_season inclusivement. Point de départ du bilan : l'app y ajoute les saisons de
--   pool_honor_roll plus récentes que through_season (jamais celles d'avant, déjà comptées).
--
-- À exécuter dans Supabase SQL Editor (staging puis prod).

CREATE TABLE IF NOT EXISTS pool_honor_roll (
  id           BIGSERIAL   PRIMARY KEY,
  season       TEXT        NOT NULL,
  rank         INTEGER     NOT NULL CHECK (rank >= 1),
  pooler_name  TEXT        NOT NULL,
  pooler_id    UUID,
  points       NUMERIC,
  source       TEXT        NOT NULL DEFAULT 'app' CHECK (source IN ('marqueur', 'app')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (season, rank)
);

CREATE INDEX IF NOT EXISTS idx_pool_honor_roll_pooler ON pool_honor_roll(pooler_id);

CREATE TABLE IF NOT EXISTS pool_honor_baseline (
  pooler_name     TEXT        PRIMARY KEY,
  pooler_id       UUID,
  through_season  TEXT        NOT NULL,
  seasons_played  INTEGER     NOT NULL DEFAULT 0,
  first_places    INTEGER     NOT NULL DEFAULT 0,
  second_places   INTEGER     NOT NULL DEFAULT 0,
  third_places    INTEGER     NOT NULL DEFAULT 0,
  fourth_places   INTEGER     NOT NULL DEFAULT 0,
  fifth_places    INTEGER     NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE pool_honor_roll ENABLE ROW LEVEL SECURITY;
ALTER TABLE pool_honor_baseline ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "lecture publique pool_honor_roll" ON pool_honor_roll;
CREATE POLICY "lecture publique pool_honor_roll" ON pool_honor_roll FOR SELECT USING (true);
DROP POLICY IF EXISTS "lecture publique pool_honor_baseline" ON pool_honor_baseline;
CREATE POLICY "lecture publique pool_honor_baseline" ON pool_honor_baseline FOR SELECT USING (true);
-- Écritures : createAdminClient() depuis une Server Action qui vérifie l'admin, ou le script Python.
