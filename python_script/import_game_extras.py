"""
Tirs bloqués et mises au jeu par joueur et par match — simulateur de barème (David, 2026-12-22,
docs/nouveau_bareme_pointage.md, page /admin/donnees?tab=bareme).

Remplit les colonnes blocked_shots, faceoff_wins, faceoff_losses, hits, shots des lignes player_game_logs
DÉJÀ présentes (saison régulière de la saison active) : ne crée jamais de ligne.
  - tirs bloqués, mises en échec, tirs au but : boxscore de la LNH (blockedShots, hits, sog) ;
  - mises au jeu : play-by-play (winningPlayerId / losingPlayerId de chaque mise au jeu) — le
    boxscore ne donne qu'un pourcentage.

STAGING SEULEMENT : lit python_script/.env.staging, jamais .env (prod). Les colonnes n'existent
qu'après la migration supabase_migrations/game_logs_bareme_extras.sql.

    python import_game_extras.py            # dry-run, aucune écriture
    python import_game_extras.py --apply    # écrit seulement les lignes qui changent
"""

import argparse
import os
import sys
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

import requests
from dotenv import load_dotenv
from supabase import create_client

from db_diff import fetch_all, rows_differ

sys.stdout.reconfigure(encoding='utf-8')
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, '.env.staging'), override=True)

NHL_WEB = 'https://api-web.nhle.com'
GAME_TYPE = 2
PAUSE_SECONDS = 0.2
EXTRA_FIELDS = ['blocked_shots', 'faceoff_wins', 'faceoff_losses', 'hits', 'shots']


def get_json(url: str) -> dict:
    for attempt in range(3):
        try:
            r = requests.get(url, timeout=20)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # noqa: BLE001 — on réessaie puis on remonte l'erreur
            if attempt == 2:
                raise
            print(f'  [nouvel essai] {url} : {e}')
            time.sleep(2)
    return {}


def season_games(nhl_season: int, first_day: str, last_day: str) -> list[dict]:
    """Matchs de saison régulière terminés entre deux dates (AAAA-MM-JJ, heure de l'Est)."""
    games: dict[int, dict] = {}
    day = datetime.strptime(first_day, '%Y-%m-%d').date()
    end = datetime.strptime(last_day, '%Y-%m-%d').date()
    while day <= end:
        data = get_json(f'{NHL_WEB}/v1/schedule/{day.isoformat()}')
        for d in data.get('gameWeek', []):
            if d.get('date', '') > last_day or d.get('date', '') < first_day:
                continue
            for g in d.get('games', []):
                if g.get('gameType') == GAME_TYPE and g.get('season') == nhl_season \
                        and g.get('gameState') in ('OFF', 'FINAL'):
                    games[g['id']] = {'id': g['id'], 'date': d['date']}
        day += timedelta(days=7)
        time.sleep(PAUSE_SECONDS)
    return sorted(games.values(), key=lambda g: (g['date'], g['id']))


def game_extras(game_id: int) -> dict[int, dict]:
    """nhl_id → {blocked_shots, faceoff_wins, faceoff_losses} pour un match."""
    out: dict[int, dict] = defaultdict(lambda: {'blocked_shots': 0, 'faceoff_wins': 0, 'faceoff_losses': 0, 'hits': 0, 'shots': 0})
    box = get_json(f'{NHL_WEB}/v1/gamecenter/{game_id}/boxscore')
    for side in ('homeTeam', 'awayTeam'):
        team = box.get('playerByGameStats', {}).get(side, {})
        for slot in ('forwards', 'defense'):
            for p in team.get(slot, []):
                if p.get('playerId'):
                    out[p['playerId']]['blocked_shots'] = int(p.get('blockedShots', 0) or 0)
                    out[p['playerId']]['hits'] = int(p.get('hits', 0) or 0)
                    out[p['playerId']]['shots'] = int(p.get('sog', 0) or 0)
    pbp = get_json(f'{NHL_WEB}/v1/gamecenter/{game_id}/play-by-play')
    for play in pbp.get('plays', []):
        if play.get('typeDescKey') != 'faceoff':
            continue
        d = play.get('details') or {}
        if d.get('winningPlayerId'):
            out[d['winningPlayerId']]['faceoff_wins'] += 1
        if d.get('losingPlayerId'):
            out[d['losingPlayerId']]['faceoff_losses'] += 1
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description='Tirs bloqués et mises au jeu (staging, simulateur de barème).')
    parser.add_argument('--apply', action='store_true', help='Écrire (sinon dry-run)')
    args = parser.parse_args()

    url = os.getenv('SUPABASE_URL', '')
    db = create_client(url, os.getenv('SUPABASE_SERVICE_KEY'))
    print(f'Base : {url}')

    season = db.table('pool_seasons').select('season').eq('is_active', True).eq('is_playoff', False) \
        .maybe_single().execute()
    if not season or not season.data:
        print('Aucune saison régulière active.')
        return
    start = int(season.data['season'].split('-')[0])
    nhl_season = start * 10000 + start + 1

    # Lignes existantes : une seule lecture, bornée par saison et type (index).
    cols = 'id, player_id, nhl_id, game_date, game_start_time, season, game_type, goals, assists, ' \
           'goalie_wins, goalie_otl, goalie_shutouts, ' + ', '.join(EXTRA_FIELDS)
    existing = fetch_all(lambda: db.table('player_game_logs').select(cols)
                         .eq('season', nhl_season).eq('game_type', GAME_TYPE).order('id'))
    if not existing:
        print('Aucun relevé de match pour cette saison.')
        return
    by_key = {(r['nhl_id'], r['game_date']): r for r in existing}
    first_day = min(r['game_date'] for r in existing)
    yesterday = (datetime.now(timezone.utc) - timedelta(hours=5) - timedelta(days=1)).date().isoformat()
    last_day = min(max(r['game_date'] for r in existing), yesterday)
    print(f'{len(existing)} relevés de {first_day} à {last_day}.')

    games = season_games(nhl_season, first_day, last_day)
    print(f'{len(games)} matchs terminés à lire (boxscore + play-by-play).')

    changed: list[dict] = []
    matched = 0
    errors = 0
    for i, g in enumerate(games, 1):
        try:
            extras = game_extras(g['id'])
        except Exception as e:  # noqa: BLE001
            print(f'  [ERREUR] match {g["id"]} ({g["date"]}) : {e}')
            errors += 1
            continue
        for nhl_id, vals in extras.items():
            row = by_key.get((nhl_id, g['date']))
            if not row:
                continue  # joueur absent de notre base (pas de relevé) : rien à faire
            matched += 1
            if rows_differ(vals, row, EXTRA_FIELDS):
                changed.append({**row, **vals})
        if i % 50 == 0:
            print(f'  {i}/{len(games)} matchs lus, {len(changed)} ligne(s) à mettre à jour...')
        time.sleep(PAUSE_SECONDS)

    print(f'\n{matched} relevés jumelés, {len(changed)} à mettre à jour, {errors} match(s) en erreur.')
    total_bs = sum(r['blocked_shots'] for r in changed)
    total_fw = sum(r['faceoff_wins'] for r in changed)
    print(f'Dans les lignes à écrire : {total_bs} tirs bloqués, {total_fw} mises au jeu gagnées.')

    if not args.apply:
        print('[DRY-RUN] Aucune écriture. Relance avec --apply.')
        return
    for k in range(0, len(changed), 500):
        db.table('player_game_logs').upsert(changed[k:k + 500], on_conflict='id').execute()
    print(f'✓ {len(changed)} ligne(s) écrite(s).')
    if errors:
        sys.exit(1)


if __name__ == '__main__':
    main()
