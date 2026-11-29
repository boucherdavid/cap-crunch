"""
Importe le tableau d'honneur de Marqueur.com (David, 2026-11-29) — import ponctuel.

Page publique « Honneurs » du pool (standing_awards.php) :
  - HISTORIQUE : les 3 premiers de chaque saison (2011-12 à 2025-26) → pool_honor_roll
    (source='marqueur') ;
  - BILAN : saisons jouées et nombre de 1re à 5e places par pooler → pool_honor_baseline
    (point de départ du bilan, through_season = saison la plus récente de l'historique).

Les noms de Marqueur sont jumelés aux comptes (poolers.name) : nom exact sans accents ni casse,
sinon alias de NAME_ALIASES. Le dry-run affiche le jumelage ; un nom non jumelé est gardé sans
pooler_id. N'écrit que ce qui change ; ne touche jamais les saisons enregistrées par l'app
(source='app').

Cible : SUPABASE_URL / SUPABASE_SERVICE_KEY (python_script/.env = prod ; .env.staging au besoin).
  python import_honor_roll.py            # dry-run
  python import_honor_roll.py --apply    # écriture
"""

import argparse
import html
import os
import re
import sys
import unicodedata

import requests
from dotenv import load_dotenv
from supabase import create_client

from db_diff import delete_by_ids, diff_rows, fetch_all, write_batches

load_dotenv()

URL = 'https://www.marqueur.com/hockey/mbr/tools/pool/standing_awards.php?nyx=76938'
# Nom sur Marqueur (normalisé) → nom du compte dans l'app (normalisé).
NAME_ALIASES = {'sebastien st-l.': 'sebastien s.'}


def norm(s: str) -> str:
    s = unicodedata.normalize('NFD', html.unescape(s or ''))
    return ''.join(c for c in s if unicodedata.category(c) != 'Mn').strip().lower()


def text(fragment: str) -> str:
    # Marqueur encode deux fois les accents du bilan (« &amp;Eacute; »).
    plain = html.unescape(html.unescape(re.sub(r'<[^>]+>', ' ', fragment)))
    return re.sub(r'\s+', ' ', plain).replace('\xa0', ' ').strip()


def season_label(marqueur: str) -> str:
    """« 2025-2026 » → « 2025-26 »."""
    a, b = marqueur.split('-')
    return f'{a}-{b[-2:]}'


def parse(page: str):
    i, j = page.find('HISTORIQUE'), page.find('BILAN')
    if i < 0 or j < 0:
        raise RuntimeError('Sections HISTORIQUE / BILAN introuvables — la page de Marqueur a changé')
    history_html, bilan_html = page[i:j], page[j:j + 20000]

    podiums = []
    for row in re.findall(r"(?s)<tr class='tr lh26'>(.*?)</tr>", history_html):
        m = re.search(r'>(\d{4}-\d{4})</a>', row)
        if not m:
            continue
        for rank, name in re.findall(r'(?s)<div>(\d)-(?:&nbsp;|\s)*<a[^>]*>(.*?)</a>', row):
            podiums.append({'season': season_label(m.group(1)), 'rank': int(rank), 'name': text(name)})

    bilan = []
    for row in re.findall(r"(?s)<tr class='tr lh26'>(.*?)</tr>", bilan_html):
        cells = [text(c) for c in re.findall(r"(?s)<td[^>]*>(.*?)</td>", row)]
        if len(cells) != 7:
            continue
        name = re.sub(r'^\d+-\s*', '', cells[0])
        nums = [0 if c in ('-', '') else int(c) for c in cells[1:]]
        bilan.append({'name': name.title() if name.isupper() else name, 'raw': name, 'nums': nums})
    if not podiums or not bilan:
        raise RuntimeError(f'Lecture incomplète : {len(podiums)} podiums, {len(bilan)} lignes de bilan')
    return podiums, bilan


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    res = requests.get(URL, headers={'User-Agent': 'Mozilla/5.0'}, timeout=30)
    res.raise_for_status()
    res.encoding = 'utf-8'
    podiums, bilan = parse(res.text)

    db = create_client(os.environ['SUPABASE_URL'], os.environ['SUPABASE_SERVICE_KEY'])
    poolers = db.table('poolers').select('id, name').execute().data
    by_norm = {norm(p['name']): p for p in poolers}

    def match(name: str):
        n = norm(name)
        return by_norm.get(n) or by_norm.get(NAME_ALIASES.get(n, ''))

    print('Jumelage des noms :')
    names = sorted({p['name'] for p in podiums} | {norm(b['raw']) for b in bilan}, key=norm)
    seen = set()
    for name in names:
        if norm(name) in seen:
            continue
        seen.add(norm(name))
        p = match(name)
        print(f"  {name:<20} → {p['name'] if p else '⚠ AUCUN COMPTE (gardé sans lien)'}")

    through = max(p['season'] for p in podiums)
    roll_rows = []
    for p in podiums:
        acc = match(p['name'])
        roll_rows.append({
            'season': p['season'], 'rank': p['rank'],
            'pooler_name': acc['name'] if acc else p['name'], 'pooler_id': acc['id'] if acc else None,
            'points': None, 'source': 'marqueur',
        })
    base_rows = []
    for b in bilan:
        acc = match(b['raw'])
        n = b['nums']
        base_rows.append({
            'pooler_name': acc['name'] if acc else b['name'], 'pooler_id': acc['id'] if acc else None,
            'through_season': through, 'seasons_played': n[0], 'first_places': n[1],
            'second_places': n[2], 'third_places': n[3], 'fourth_places': n[4], 'fifth_places': n[5],
        })

    print(f'\nHistorique : {len(roll_rows)} podiums, {len({r["season"] for r in roll_rows})} saisons '
          f'({min(r["season"] for r in roll_rows)} à {through})')
    print('Bilan (point de départ jusqu\'à ' + through + ') :')
    for r in base_rows:
        print(f"  {r['pooler_name']:<16} saisons {r['seasons_played']:>2} | 1re {r['first_places']} · 2e {r['second_places']}"
              f" · 3e {r['third_places']} · 4e {r['fourth_places']} · 5e {r['fifth_places']}")

    existing_roll = fetch_all(lambda: db.table('pool_honor_roll').select('id, season, rank, pooler_name, pooler_id, points, source')
                              .eq('source', 'marqueur').order('id'))
    app_seasons = {r['season'] for r in db.table('pool_honor_roll').select('season').eq('source', 'app').execute().data}
    roll_rows = [r for r in roll_rows if r['season'] not in app_seasons]
    ins_r, upd_r, del_r = diff_rows(roll_rows, existing_roll, ['season', 'rank'], carry_id=True)
    existing_base = db.table('pool_honor_baseline').select('*').execute().data
    ins_b, upd_b, del_b = diff_rows(base_rows, existing_base, ['pooler_name'])

    print(f'\npool_honor_roll : {len(ins_r)} à insérer, {len(upd_r)} à modifier, {len(del_r)} à supprimer')
    print(f'pool_honor_baseline : {len(ins_b)} à insérer, {len(upd_b)} à modifier, {len(del_b)} à supprimer')
    if not args.apply:
        print('\nDry-run — rien n\'a été écrit. Relance avec --apply.')
        return 0

    write_batches(db, 'pool_honor_roll', ins_r)
    write_batches(db, 'pool_honor_roll', upd_r, upsert=True)
    delete_by_ids(db, 'pool_honor_roll', [r['id'] for r in del_r])
    write_batches(db, 'pool_honor_baseline', ins_b + upd_b, upsert=True, on_conflict='pooler_name')
    for r in del_b:
        db.table('pool_honor_baseline').delete().eq('pooler_name', r['pooler_name']).execute()
    print('\nÉcrit.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
