-- Simulateur de barème (David, 2026-12-22 — docs/nouveau_bareme_pointage.md) : tirs bloqués et
-- mises au jeu gagnées/perdues par joueur et par match, pour comparer le classement avec un
-- nouveau barème (/admin/donnees?tab=bareme). Remplies par python_script/import_game_extras.py.
--
-- STAGING SEULEMENT pour l'instant : le classement officiel ne lit pas ces colonnes. À rouler en
-- prod seulement si le barème est adopté (avec l'import de nuit adapté).

ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS blocked_shots  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS faceoff_wins   INTEGER NOT NULL DEFAULT 0;
ALTER TABLE player_game_logs ADD COLUMN IF NOT EXISTS faceoff_losses INTEGER NOT NULL DEFAULT 0;
