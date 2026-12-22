-- Simulateur de barème, ajout (David, 2026-12-22) : mises en échec et tirs au but par joueur et par
-- match (boxscore de la LNH), en plus de game_logs_bareme_extras.sql. Remplies par
-- python_script/import_game_extras.py. STAGING SEULEMENT, comme la première.

ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS hits  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS shots INTEGER NOT NULL DEFAULT 0;
