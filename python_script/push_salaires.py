"""
Pousse les fichiers de salaires (CSV PuckPedia) sur main et staging après un pipeline prod
(David, 2026-12-13). Sans cet envoi, le prochain import GitHub relit les anciens CSV du dépôt et
remet les anciens salaires (Edvinsson, 2026-12-07).

  - Aucun salaire déjà connu ne change : envoi automatique (une nouvelle signature est normale).
  - Sinon : la liste est affichée et une confirmation est demandée.

Le commit est construit à part, directement par-dessus origin/main et origin/staging (index
temporaire) : seuls les CSV partent, jamais le code en cours ni ce qui attend sur staging.

Appelé par run_pipeline_prod.ps1 (option --no-push pour sauter l'étape). À la main :
    python push_salaires.py
"""
import os
import subprocess
import sys
import tempfile
from datetime import date

import compare_salaires

sys.stdout.reconfigure(encoding='utf-8')

REPO = os.path.dirname(compare_salaires.BASE_DIR)
PATHS = [
    ':(glob)python_script/PuckPedia_*.csv',
    ':(glob)python_script/teams_offline/*.csv',
    'python_script/source/cap_overrides.csv',
]
ROUGE, VERT, FIN = '\033[91m', '\033[92m', '\033[0m'


class GitError(Exception):
    pass


def git(*args, index=None, ok_codes=(0,)):
    env = {**os.environ, **({'GIT_INDEX_FILE': index} if index else {})}
    r = subprocess.run(['git', *args], cwd=REPO, env=env, capture_output=True, text=True, encoding='utf-8')
    if r.returncode not in ok_codes:
        raise GitError(f"git {args[0]} : {r.stderr.strip()}")
    return r.stdout.strip() if ok_codes == (0,) else r.returncode


def is_ancestor(a, b):
    return git('merge-base', '--is-ancestor', a, b, ok_codes=(0, 1)) == 0


def commit_csv_on(base, parents, message):
    """Commit = arbre de `base` avec les CSV du poste ; None si rien ne change."""
    with tempfile.TemporaryDirectory() as tmp:
        index = os.path.join(tmp, 'index')
        git('read-tree', base, index=index)
        git('add', '-A', '--', *PATHS, index=index)
        tree = git('write-tree', index=index)
    if tree == git('rev-parse', f'{base}^{{tree}}') and len(parents) == 1:
        return None
    return git('commit-tree', tree, *[x for p in parents for x in ('-p', p)], '-m', message)


def sync_local(branch, old, new):
    """Avance la branche locale si elle était à jour, sans toucher aux autres fichiers du poste."""
    if git('rev-parse', '--verify', '-q', f'refs/heads/{branch}', ok_codes=(0, 1)) != 0:
        return
    if git('rev-parse', f'refs/heads/{branch}') != old:
        print(f'ℹ️  Ta branche locale {branch} a des commits différents du dépôt : fais un git pull au besoin.')
        return
    current = git('rev-parse', '--abbrev-ref', 'HEAD') == branch
    if current and git('diff', '--name-only', old, new) != git('diff', '--name-only', old, new, '--', *PATHS):
        print(f'ℹ️  Branche {branch} à mettre à jour sur ce poste : git pull.')
        return
    git('update-ref', f'refs/heads/{branch}', new, old)
    if current:
        git('reset', '-q', '--', *PATHS)


def warn_not_pushed(reason):
    print(f'\n{ROUGE}❌ Fichiers de salaires NON poussés : {reason}')
    print('   Le prochain import GitHub remettra les anciens salaires en prod.')
    print(f'   Pour les pousser : python push_salaires.py (dans python_script, avec le venv).{FIN}')


def main():
    print('\n' + '=' * 60 + '\n  5. Envoi des fichiers de salaires\n' + '=' * 60)
    try:
        git('fetch', '-q', 'origin', 'main', 'staging')
        old_main, old_staging = git('rev-parse', 'origin/main'), git('rev-parse', 'origin/staging')
        message = (f'chore(data): mise à jour salaires/contrats PuckPedia ({date.today().isoformat()})')
        new_main = commit_csv_on(old_main, [old_main], message)
        if new_main is None:
            print('✅ Rien à envoyer : les fichiers du dépôt sont déjà à jour.')
            return 0

        # None = comparaison impossible : on demande aussi.
        changed = compare_salaires.main('origin/main')
        if changed != 0:
            print('\nPousser quand même ces salaires en prod ? (oui/non)', flush=True)
            try:
                answer = input().strip().lower()
            except EOFError:
                answer = ''
            if answer != 'oui':
                warn_not_pushed('envoi refusé.')
                return 1

        refs = [f'{new_main}:refs/heads/main']
        new_staging = None
        if is_ancestor(old_staging, old_main):
            new_staging = new_main
        elif is_ancestor(old_main, old_staging):
            # staging a du code pas encore en prod : il le garde, et main reste son ancêtre.
            new_staging = commit_csv_on(old_staging, [old_staging, new_main], message)
        if new_staging:
            refs.append(f'{new_staging}:refs/heads/staging')
        git('push', '-q', '--atomic', 'origin', *refs)
    except (GitError, OSError) as e:
        warn_not_pushed(str(e))
        return 1

    print(f"{VERT}✅ Fichiers de salaires poussés sur main{' et staging' if new_staging else ''}.{FIN}")
    if not new_staging:
        print('⚠️  staging et main ont divergé : staging n\'a pas été mis à jour.')
    try:
        sync_local('main', old_main, new_main)
        if new_staging:
            sync_local('staging', old_staging, new_staging)
    except GitError as e:
        print(f'⚠️  Envoi réussi, mais branche locale pas mise à jour ({e}).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
