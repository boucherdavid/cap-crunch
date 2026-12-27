# Cap Crunch — Référence Projet

Ce fichier sert de référence stable pour Claude Code.
Le suivi des changements et des décisions récentes va dans `SUIVI_PROJET.md` (journal) ;
l'instantané « où on en est » (fonctionnalités, tests, en attente) va dans `ETAT_PROJET.md`.

---

## 1. Contexte du projet

Application web pour gérer un pool de hockey long terme, en remplacement d'un fichier Excel.

**Règles métier de base :**
- 8 poolers
- Alignement par pooler et par saison : 12 attaquants, 6 défenseurs, 2 gardiens (actifs) + minimum 2 réservistes
- Cap du pool = cap NHL × facteur, arrondi au million supérieur. Facteur recalculé chaque été
  (David, 2026-10-13) : bouton « Calculer le facteur » sur chaque saison (`/admin/pool?tab=config`,
  `CapFactorPanel.tsx`, calcul dans `app/lib/capFactor.ts` = transposition de
  `calcul_salaire/calcul_facteur.py` + `prix_du_marche.py`), 3 scénarios λ = 0, ½, 1, variation
  de plus de ±0,05 signalée avec la valeur bornée proposée ; toujours 8 équipes. Expliqué dans
  `/aide` (Règlements → Calcul du facteur de plafond, `aide/CapFactorContent.tsx`)
- La banque de recrues et les joueurs LTIR ne comptent pas dans la masse salariale
- Transactions gérées côté admin
- Historique conservé dans `transactions` et `transaction_items`
- Protection recrue (règle reconfirmée avec les poolers, David, 2026-10-14) : un joueur choisi au
  repêchage des recrues du pool est protégé **5 saisons, incluant celle de son repêchage**
  (repêché en 2026 → protégé de 2026-27 à 2030-31), peu importe son contrat ; tout autre joueur
  (agent libre, ou jamais étiqueté) est protégé tant que son contrat de la saison est un ELC.
  Pendant la protection, le pooler peut le remettre en banque quand il veut ; après, il doit
  l'activer. **Une seule fonction partout** : `isRookieProtected()` (`app/lib/rookieProtection.ts`)
  — jamais le statut recrue ni l'année de repêchage de la LNH. L'année d'un repêchage du pool et
  de ses choix s'affiche avec une seule année (« choix de 2027 », jamais « 2027-28 ») :
  `poolDraftYear()` (`app/lib/poolDraftYear.ts`). Correction rétroactive de l'étiquette de tout
  joueur des alignements : `/admin/init?tab=recrues` (✎, année du pool exigée pour un repêché). Quand la protection expire
  pour de vrai, la perte du statut recrue est automatique et permanente
  (`rookie_type`/`pool_draft_year` effacés), sans étape de décision séparée : un joueur déjà
  actif/réserviste reste où il est ; une recrue encore en banque (jamais promue) est activée
  automatiquement en Actif. Le pooler gère ensuite lui-même un éventuel surplus (réserve,
  libération, remise en banque tant que la protection n'est pas vraiment expirée) via le
  libre-service de `/repechage-agents-libres`. À la transition de saison, à l'inverse, tout
  actif/réserviste **encore protégé** (y compris un agent libre sous ELC jamais classé recrue)
  retourne automatiquement en banque (David, 2026-09-28 —
  montre au pooler qui y est encore admissible ; il réactive lui-même ceux qu'il garde).
  Détails en section 6.
- Calcul des points (`buildStandings()`) : seules les fenêtres où le joueur est réellement
  `actif` comptent — `recrue`/`reserviste`/`ltir` ne rapportent aucun point. Un joueur peut
  être actif plusieurs fois non consécutives dans une même saison (ex: réserve puis rappelé) ;
  chaque fenêtre active compte ses propres points, additionnés au total. Détails techniques
  (dates, `added_at`/`removed_at`, `roster_change_log`) en section 6.

**Stack :**
- Frontend : Next.js 16, React 19, TypeScript, Tailwind CSS 4
- Backend : Supabase (PostgreSQL, Auth, RLS)
- Hébergement : Vercel (`https://cap-crunch.vercel.app/`)
- Région des fonctions Vercel : `pdx1` (Oregon, `app/vercel.json`), alignée sur la base Supabase
  prod (`us-west-2`) — ne pas revenir au défaut `iad1` (lag du repêchage, 2026-10-03)
- Environnement staging distant (Vercel, branche `staging`, base Supabase staging, accessible
  aux poolers sans compte Vercel — SSO déploiement désactivé) :
  `https://cap-crunch-staging.vercel.app/`. Utile pour tester
  des fonctionnalités qui nécessitent une vraie participation à distance des poolers (ex: draft
  en direct, réponse au ballotage) — impossible à tester avec `npm run dev` local. Projets
  Vercel : `cap-crunch` (prod) et `cap-crunch-staging` (staging), tous deux liés au même repo
  GitHub `boucherdavid/cap-crunch`, `rootDirectory=app`. Repo GitHub renommé `cap-crunch`
  le 2026-07-27 (ex `DB_Hockey_Manager`) pour cohérence avec le nom de l'app.
- Différenciation visuelle local / staging / prod (raccourcis PWA installés) : `getAppEnv()`
  (`app/lib/appEnv.ts`) détecte l'environnement via `VERCEL_GIT_COMMIT_REF` (pas `VERCEL_ENV`,
  qui vaut `production` dans les deux projets Vercel) et pas de `process.env.VERCEL` en local.
  Utilisé par `manifest.ts` et `layout.tsx` pour ajouter un suffixe au nom (` (Local)` /
  ` (Staging)`) et pointer vers un jeu d'icônes distinct (`public/icons/local/`,
  `public/icons/staging/` — même pictogramme que `public/icons/` en prod, avec un badge de
  couleur "L"/"S" ajouté). Régénérer les 3 jeux d'icônes ensemble si le logo change (script
  ponctuel, pas de commande dédiée — voir session 2026-08-24 dans `SUIVI_PROJET.md`).

---

## 2. Commandes essentielles

```powershell
# Démarrer l'application en local (depuis la racine)
# Toujours contre staging — la prod réelle tourne sur Vercel, jamais démarrée/arrêtée localement.
./start_app.ps1

# Ou manuellement (utilise le contenu courant de app/.env.local, pas de bascule staging)
cd app && npm run dev

# Arrêter l'application
./stop_app.ps1
```

```powershell
# Pipeline complet (depuis la racine, PAS depuis python_script/) — cible staging ou prod selon le script
./run_pipeline_staging.ps1   # SUPABASE_URL/SUPABASE_SERVICE_KEY pris dans python_script/.env.staging
./run_pipeline_prod.ps1      # SUPABASE_URL/SUPABASE_SERVICE_KEY pris dans python_script/.env — demande confirmation

# Passer des arguments au pipeline (ex: sans scraping)
./run_pipeline_staging.ps1 --no-scrape
```

**Avant de pousser — vérifier le log** (David, 2026-10-26) : (1) le scraping ne doit pas s'être
arrêté sur « 🛑 Scraping incomplet » (une équipe non rafraîchie garde son ancien CSV — relancer
avec `--equipes`) ; (2) lire le rapport « Salaires modifiés » (étape 1b) : un salaire déjà connu
qui change n'est pas normal — vérifier sur PuckPedia, corriger au besoin dans
`python_script/source/cap_overrides.csv` (voir section 6, « Python »).

**Mise à jour courante des salaires = `./run_pipeline_prod.ps1`** (David, 2026-12-13). Il finit par
`python_script/push_salaires.py`, seulement si le pipeline a réussi :
- Pousse les CSV (`PuckPedia_*.csv`, `teams_offline/*.csv`) et `cap_overrides.csv` sur `main` et
  `staging`, dans un commit construit à part (index temporaire) : jamais le code en cours ni ce qui
  attend sur staging. Les branches locales sont avancées si elles étaient à jour.
- Salaire déjà connu modifié (comparé à `origin/main`) → liste affichée, il faut répondre « oui ».
  Une nouvelle signature (vide → montant) part sans question.
- `--no-push` saute l'étape. Relance à la main : `venv/Scripts/python.exe push_salaires.py`.
- Le push sur `main` relance `import.yml` (prod, mêmes fichiers, donc presque rien à écrire).
- **Pourquoi** : sans ce push, le prochain import relit les anciens CSV et efface les nouveaux
  salaires (Edvinsson, 2026-12-07).

Le pipeline **staging** ne pousse rien (un essai n'a jamais d'effet en prod). Si David n'a roulé que
celui-là et veut ses salaires en prod : vérifier le log, puis lancer `push_salaires.py`, sans attendre
la demande — le scraping est le même peu importe la cible.

```bash
# Pipeline Python complet (manuel — cible toujours prod via python_script/.env,
# sauf si SUPABASE_URL/SUPABASE_SERVICE_KEY sont déjà définis dans la session)
cd python_script
python run_pipeline.py

# Sans scraping (import seul)
python run_pipeline.py --no-scrape

# Étapes individuelles
python scrape_puckpedia.py     # 1. Scraping PuckPedia → CSV (code 2 si une équipe a échoué)
python scrape_puckpedia.py --equipes CAR,NJD   # relance ciblée des équipes en échec
python compare_salaires.py     # 1b. Salaires modifiés vs version du dépôt (lecture seule)
python import_supabase.py      # 2. Import joueurs/contrats → Supabase (+ contract_change_alerts)
python import_drafts.py        # 3. Import repêchages NHL (5 dernières saisons)
python backfill_nhl_ids.py     # 4. nhl_id manquants (aussi fait chaque nuit par import_regular_stats.py)
python push_salaires.py        # 5. Envoi des CSV dans le dépôt (pipeline prod seulement)
```

```bash
# Synchroniser l'historique de roster (pooler_rosters, roster_change_log, ownership des
# picks) de la saison régulière active, de staging vers prod — évite de ressaisir
# manuellement en prod une reconstruction d'historique déjà validée en staging.
# Portée limitée : PAS les joueurs/contrats (pipeline PuckPedia), PAS les comptes
# poolers, PAS la config de saison. Remplacement complet (delete + reinsert), jamais
# incrémental. Voir python_script/sync_staging_to_prod.py pour le détail du mapping
# joueurs (players.id peut diverger entre les deux bases — mappé par nhl_id puis nom).
cd python_script
python sync_staging_to_prod.py           # dry-run — aucune écriture, affiche le rapport
python sync_staging_to_prod.py --apply   # exécution réelle — demande confirmation "oui"
```

```bash
# Sens inverse (David, 2026-10-04) : copie les alignements RÉELS de prod vers staging, pour
# tester sur de vraies données. Toutes les saisons qui ont des alignements/transactions en prod
# (ex : 2025-26 et 2026-27) : pooler_rosters, roster_change_log, journal (transactions +
# items), état pré-saison et réglages de pool_seasons → remplacement complet en staging ;
# choix de repêchage mis à jour sur place (jumelés par saison/propriétaire d'origine/ronde).
# Depuis le 2026-10-06 : aussi les blessures, les demandes de LTIR et app_settings ; les suivis de
# retour au jeu (ltir_return_watch) sont vidés et reconstruits par l'app.
# Pas de ballotage, d'échanges proposés ni de marché. Écrit toujours dans staging seulement.
# Habitude de David : rafraîchir staging avant chaque séance de test. Bouton « Copier la prod vers
# staging » sur /admin/donnees (staging et local seulement), qui lance
# .github/workflows/sync_prod_to_staging.yml — jamais planifié, une copie effacerait les tests en cours.
cd python_script
python sync_prod_to_staging.py           # dry-run
python sync_prod_to_staging.py --apply   # exécution réelle (staging), sans confirmation
```

```bash
# Régénère l'outil de backup manuel (David, 2026-09-21, étendu le 2026-09-22) — snapshot HTML
# autonome de la saison active en PROD, éditable à la main dans le navigateur (localStorage)
# sans dépendre de l'app/Supabase — filet de sécurité en cas de pépin, mais aussi un vrai outil
# de gestion manuelle : alignements triés par position/actif/réserviste/recrue comme le site,
# ajout de n'importe quel joueur LNH (pas seulement ceux déjà repêchés), table de contrats de
# tous les joueurs LNH, choix de repêchage par pooler, journal éditable (auto-loggé par les
# ajustements d'alignement + saisie manuelle libre avec sa propre date effective), sélecteur de
# saison active pour les salaires, cap du pool ajustable, conformité 12/6/2 par pooler. Cible
# toujours prod (python_script/.env), comme les autres scripts — utiliser `.env.staging` pour
# prévisualiser sans toucher prod. Régénéré aussi automatiquement chaque dimanche
# (.github/workflows/backup_tool.yml), qui commite/pousse le fichier régénéré directement sur
# la branche par défaut (backup/ n'est PAS dans .gitignore). Téléchargeable par les poolers et
# relançable par l'admin depuis l'app : page /copie-de-secours (voir section 5).
cd python_script
python generate_backup_tool.py   # écrit backup/pool_backup.html
```

```bash
# Scrape les blessures LNH (CBS Sports en principal, ESPN en recoupement) et met à jour
# player_injuries (David, 2026-09-23) — aide au suivi du LTIR, voir section 6. Contrairement aux
# projections CBS (collées à la main dans un Excel), ces pages sont directement scrapables (HTML
# rendu côté serveur, y compris le JSON structuré d'ESPN). Cible toujours prod comme les autres
# scripts — utiliser `.env.staging` pour tester sans toucher prod. Vrai upsert (pas un
# remplacement complet) : `first_seen_at` est préservé tant qu'un joueur reste dans la liste CBS,
# pour calculer l'admissibilité LTIR. Régénéré aussi automatiquement chaque jour
# (.github/workflows/injuries.yml, 16h UTC/midi ET — les blessures changent vite, contrairement
# au pipeline hebdomadaire).
cd python_script
python scrape_injuries.py            # dry-run — aucune écriture, affiche le jumelage
python scrape_injuries.py --apply    # exécution réelle, sans confirmation (voir section 4)
```

```bash
# Importe les stats avancées MoneyPuck dans player_advanced_stats (David, 2026-10-01) — pages
# /analytique/stats-avancees et /analytique/analyse. Synchronisation par saison, seules les lignes modifiées sont écrites (saison = année de début, 2025 =
# 2025-26). Cible prod comme les autres scripts. Quotidien : .github/workflows/advanced_stats.yml
# (11h UTC, saison courante seulement ; entrée `seasons` pour importer d'autres saisons à la
# main — en base : 2020-21 et suivantes). Victoires/blanchissages des gardiens ajoutés depuis
# l'API stats de la LNH. Mention « MoneyPuck.com » obligatoire là où les données sont affichées.
cd python_script
python import_advanced_stats.py                      # saison courante seulement
python import_advanced_stats.py --seasons 2023 2024  # saisons précises
python import_advanced_stats.py --dry-run            # aucune écriture
```

```bash
# Simulateur de barème (David, 2026-12-22 — docs/nouveau_bareme_pointage.md) : STAGING SEULEMENT.
# Remplit blocked_shots / faceoff_wins / faceoff_losses / hits / shots des player_game_logs existants
# (boxscore + play-by-play de la LNH) ; lit toujours .env.staging. Migrations préalables (staging) :
# game_logs_bareme_extras.sql et game_logs_bareme_extras_2.sql. Pondérations par statistique et par
# position (D / A), dont un bonus par but. Page : /admin/donnees?tab=bareme
# (onglet masqué en prod) — buildStandings(..., simulation) calcule le classement avec des points de
# plus par tir bloqué (D, A) et mise au jeu nette/gagnée (A), côte à côte avec l'actuel. Rien n'est
# écrit, le classement officiel ne lit jamais ces colonnes.
cd python_script
python import_game_extras.py            # dry-run
python import_game_extras.py --apply
```

```bash
# Joueurs en AHL et joueurs laissés de côté (« Scratch ») — David, 2026-11-04. Lit les alignements
# actuels des 32 clubs de l'AHL (HockeyTech) et des 32 équipes de la LNH, et les calendriers des
# équipes ; écrit player_ahl_assignments et player_lineup_status (seulement ce qui change). Cible
# prod comme les autres scripts (`.env.staging` pour staging). Quotidien : ahl_assignments.yml
# (14h UTC), aussi dans le panneau « Mises à jour automatiques » de /admin/donnees.
cd python_script
python scrape_ahl_assignments.py            # dry-run — affiche les jumelages douteux et les scratches
python scrape_ahl_assignments.py --apply    # exécution réelle, sans confirmation
```

---

## 3. Structure du projet

```text
Hockey_Pool_App/
├── CLAUDE.md                  ← Ce fichier (référence stable)
├── SUIVI_PROJET.md            ← Journal de bord actif (à mettre à jour chaque session)
├── ETAT_PROJET.md             ← Instantané de l'état courant (réécrit chaque session)
├── schema.sql                 ← Schéma de référence de la base de données
├── start_app.ps1              ← Démarrer l'app localement (toujours contre staging)
├── stop_app.ps1               ← Arrêter l'app localement
├── .mcp.json                  ← Configuration MCP pour Claude Code
├── .gitignore
├── .claude/
│   ├── settings.json
│   └── settings.local.json
├── .github/
│   └── workflows/
│       ├── import.yml             ← Import des CSV du dépôt (push des CSV + manuel ; horaire du lundi retiré le 2026-12-13)
│       ├── keepalive_staging.yml  ← Ping staging (jeudi 6h UTC) pour éviter pause Supabase
│       ├── backup_tool.yml        ← Régénère backup/pool_backup.html (dimanche 12h UTC + manuel)
│       ├── injuries.yml           ← Scrape blessures CBS + ESPN + MoneyPuck (quotidien 16h UTC (midi ET) + manuel)
│       ├── advanced_stats.yml     ← Stats avancées MoneyPuck (quotidien 11h UTC + manuel)
│       ├── line_combos.yml        ← Trios et paires Daily Faceoff (quotidien 15h UTC + manuel)
│       ├── ahl_assignments.yml    ← Joueurs en AHL, alignements HockeyTech + LNH (quotidien 14h UTC + manuel)
│       └── sync_prod_to_staging.yml ← Copie prod → staging (manuel seulement, bouton sur /admin/donnees en staging)
├── app/                       ← Application Next.js
│   ├── CLAUDE.md              ← Règles spécifiques Next.js/TypeScript
│   ├── AGENTS.md
│   ├── proxy.ts               ← Auth middleware (PAS middleware.ts)
│   ├── next.config.ts
│   ├── app/                   ← Pages et composants
│   │   ├── components/
│   │   └── lib/
│   └── ...
├── python_script/             ← Pipeline de données
│   ├── run_pipeline.py        ← Point d'entrée principal
│   ├── scrape_puckpedia.py
│   ├── import_supabase.py
│   ├── import_drafts.py
│   ├── generate_backup_tool.py ← Génère backup/pool_backup.html (voir section 2)
│   ├── scrape_injuries.py      ← Scrape les blessures LNH, CBS + ESPN + MoneyPuck (voir section 2)
│   ├── import_advanced_stats.py ← Stats avancées MoneyPuck (voir section 2)
│   ├── scrape_line_combos.py   ← Trios et paires actuels, Daily Faceoff (dry-run par défaut, --apply)
│   ├── scrape_ahl_assignments.py ← Joueurs en AHL + laissés de côté (dry-run par défaut, --apply)
│   ├── push_salaires.py        ← Pousse les CSV sur main et staging à la fin du pipeline prod
│   ├── compare_salaires.py     ← Rapport des salaires modifiés avant de pousser les CSV (lecture seule)
│   ├── source/cap_overrides.csv ← Corrections manuelles du cap hit, appliquées à l'import
│   ├── source/                ← CSV générés par le scraping
│   ├── teams_offline/
│   ├── diagnostics/
│   └── archive/
├── backup/                    ← Généré (pool_backup.html) — pas de code source ici
└── supabase_migrations/       ← Migrations SQL historiques
```

---

## 4. Base de données

**Tables principales :**
- `teams`, `players`, `player_contracts`
- `pool_seasons`, `poolers`, `pooler_rosters`
- `roster_change_log` (utilisée par `statusAt()`/`buildStandings()`, voir section 6 — PAS
  `roster_changes`, table legacy distincte, jamais réellement utilisée), `pool_draft_picks`
- `transactions`, `transaction_items`
- `scoring_config`
- `push_subscriptions` (notifications push)
- `player_stat_snapshots` (snapshots pour classements)
- `playoff_pool_rosters`, `playoff_participating_teams`, `playoff_eliminations`,
  `playoff_pool_standings_cache` (pool des séries — PAS `series_round_rosters`, qui
  n'existe pas malgré une ancienne mention ici)
- `cap_signing_watch` (conformité cap continue, voir section 6)
- `player_ahl_assignments` (joueurs de notre base dans un alignement de l'AHL et dans aucun de la LNH —
  badge « AHL », voir section 6, une ligne par joueur, `python_script/scrape_ahl_assignments.py`)
- `player_lineup_status` (joueurs dans un alignement de la LNH : matchs consécutifs de leur équipe
  qu'ils n'ont pas joués — badge « Scratch » (laissé de côté), voir section 6)
- `player_injuries` (suivi des blessures LNH, CBS Sports + ESPN en recoupement — voir section 6,
  une ligne par joueur blessé, upsert quotidien par `python_script/scrape_injuries.py`)
- `player_advanced_stats` (stats avancées MoneyPuck par saison/situation/joueur, clé `nhl_id` —
  `/analytique/stats-avancees` et `/analytique/analyse`, importée par
  `python_script/import_advanced_stats.py`)
- `line_advanced_stats` (stats des trios et paires réellement joués, 5 contre 5, par saison — MoneyPuck)
- `team_line_combos` (trios/paires/unités spéciales actuels, une ligne par joueur et par groupe —
  Daily Faceoff, `python_script/scrape_line_combos.py`, remplacement complet par équipe)
- `ltir_requests` (demandes de mise sur LTIR en attente d'approbation admin — voir section 6)
- `nhl_transaction_alerts` (signatures, échanges et changements d'équipe de la LNH déjà signalés —
  voir section 6, « Signatures et échanges de la LNH »)
- `pool_honor_roll`/`pool_honor_baseline` (tableau d'honneur, `/tableau-honneur` — voir section 5)
- `contract_change_alerts` (salaires modifiés d'un import à l'autre — filet de sécurité, voir
  section 6, « Python »)
- `ltir_return_watch` (joueurs sur LTIR de retour au jeu, avec date limite de réintégration —
  voir section 6)
- `trade_market_listings`/`trade_market_requests` (marché des échanges, `/marche-echanges` —
  éléments offerts et « Je cherche », avec `expires_on` ; retrait automatique paresseux par
  `cleanupTradeMarket()`, `app/lib/tradeMarket.ts`)
- `meeting_polls`, `meeting_poll_dates`, `meeting_poll_responses`, `meeting_poll_comments`
  (sondage de planification, `/planification` — le babillard `meeting_poll_comments` est
  propre à ce sondage, distinct de `bulletin_posts`/`bulletin_comments` ci-dessous)
- `bulletin_posts`, `bulletin_comments` (babillard global, `/babillard` — communications de
  l'admin à tout le pool, commentables par les poolers)
- `presaison_draft_state` (file d'attente partagée du repêchage des agents libres pré-saison —
  une ligne par saison régulière, lue par `/admin/init?tab=presaison` et
  `/repechage-agents-libres` — voir section 5)
- `presaison_pooler_ready` (déclaration "mon alignement est prêt" par pooler, une ligne par
  saison+pooler — voir section 5)
- `waiver_claims`/`waiver_claim_requests` (ballotage en cours de saison — une claim par
  libération, une request par pooler l'ayant réclamée — voir section 6)
- `trade_offers`/`trade_offer_items` (transactions proposées entre poolers, approbation admin
  — voir section 6)
- `watchlists`/`watchlist_items` (« Mes listes », listes privées de joueurs à surveiller — voir
  section 6) et `simulation_scenarios` (scénarios de `/simulation`) : **privées**, RLS activée
  sans aucune politique — accès uniquement par `createAdminClient()` filtré sur l'utilisateur
  connecté ; l'admin ne voit jamais les listes/scénarios d'un autre pooler (David, 2026-09-27)

**Conventions :**
- Statuts joueurs : `ELC`, `RFA`, `UFA`
- Types de roster : `actif`, `reserviste`, `recrue`, `ltir`
- Types de recrue (`rookie_type`) : `repeche`, `agent_libre`
- `pool_seasons.is_playoff = true` → saison des séries active

---

## 5. Routes applicatives

Vérifié par lecture du code le 2026-07-17 (build `next build` + grep des liens réels) —
mettre à jour cette section dès qu'une route ou un onglet admin change (voir section 11).

**Utilisateur :**
`/` `/login` `/joueurs` `/statistiques` `/statistiques/ahl` `/statistiques/blessures`
(David, 2026-09-23 — table des blessures LNH en cours, source `player_injuries`/CBS Sports,
voir section 6 ; colonne "Dans le pool" indique qui possède chaque joueur blessé, peu importe
son type de roster, ou "Disponible" si personne) `/repechage` `/repechage-recrues` `/calendrier`
`/poolers` (cartes : masse, actifs, choix, et signatures de la saison — agents libres et LTIR utilisés sur la limite, avec les noms, 2026-11-20) `/poolers/[id]` `/journal-transactions` (historique en lecture seule — pas de
saisie pooler ; distinct de `/admin/transactions`, l'outil admin ; filtres pooler et joueur ;
pooler + joueur choisis → encadré « Périodes actives » (`ActivePeriodsPanel.tsx`, David
2026-10-18) : matchs comptés par `getStandings()` vs relevé officiel de la LNH
(`lib/nhlPlayerGames.ts`, cache 1 h, aucune lecture Supabase), écart en ambre ; depuis le
2026-11-15, une carte par panier soumis (transaction × pooler) : « Sort des actifs » ⇄ « Entre dans
les actifs » jumelés par position, autres mouvements, et « ✓ Le compte des actifs balance » ou
« ⚠ Actifs : −1 attaquant » — pour recouper avec Marqueur ; le filtre joueur garde le panier entier
et surligne le joueur) `/classement`
`/classement/hebdomadaire` `/classement/mensuel` (David, 2026-09-17 — mêmes données que
`/classement`, `buildStandings()` juste borné à une semaine lundi-dimanche ou un mois civil,
heure de l'Est ; navigation précédent/suivant, voir section 6) `/resultats`
(récap veille)
`/gestion-series` (soumettre ses choix séries) `/classement-series` (classement séries)
`/gestion-effectifs` (3 onglets, David 2026-09-15, **Échanges** ajouté le 2026-09-21 :
**Mouvements**, l'outil existant ; **Ballotage**, réclamer un joueur libéré en cours de
saison ; **Échanges**, proposer/répondre à des transactions entre poolers — voir section 6
pour les trois) `/draft-center` (classement des prospects, vue publique)
`/dashboard` (redirige vers son propre alignement ; `/poolers/[id]` garde l'onglet ouvert dans
`?onglet=` et le conserve en changeant de pooler) `/marche-echanges` (marché des échanges, menu Le pool — David, 2026-10-03 : joueurs/choix offerts
avec note et expiration, « Je cherche », push aux autres poolers, encadré sur l'accueil ; « Faire une
offre » ouvre `/gestion-effectifs?tab=echanges&avec=<pooler>&recoit=player-<id>|pick-<id>` pré-rempli)
`/meilleurs-disponibles` (menu Le pool — David, 2026-10-05 : top 15 + « Voir plus » des
attaquants/défenseurs/gardiens absents de tout alignement ET sous contrat pour la saison active,
classés selon les points avec `scoring_config` ; total ou points par match (minimum 25 % des matchs
du meneur, moitié pour les gardiens) ; saison en cours ou précédente via `?saison=precedente` ;
filtres équipe et salaire maximum saisi en M$ (2026-11-02), appliqués à l'écran sans lecture de plus)
`/tableau-honneur` (menu Le pool — David, 2026-11-29 : podiums de 2011-12 à 2025-26 importés de
Marqueur par `python_script/import_honor_roll.py` (ponctuel, dry-run / `--apply`), puis les 8 positions
enregistrées par l'admin en fin de saison (« Enregistrer le classement final », `getStandings()`) ; bilan
= celui de Marqueur jusqu'à `through_season` + saisons plus récentes — `lib/honorRoll.ts`, en cache,
vidé par `updateTag('honor-roll')` ; tables `pool_honor_roll`/`pool_honor_baseline`)
`/comparaison-marqueur` (redirection vers `/admin/effectifs?tab=marqueur` depuis le 2026-10-17 —
voir section 6)
`/listes` (« Mes listes », menu Mon équipe —
voir section 6) `/compte` `/signaler` `/aide` `/a-propos`
(David, 2026-09-23 — « tour d'horizon » statique des fonctionnalités consultables/en
libre-service, regroupé par section de menu avec lien direct vers chaque page ; distinct
d'`/aide` (guide pas-à-pas + règlements) — les deux se renvoient l'un vers l'autre. Généré à
partir d'un résumé produit pour recueillir les retours de quelques poolers ; ajouté au menu
Ressources) `/copie-de-secours` (David, 2026-09-30 — télécharger `backup/pool_backup.html`, lu
directement sur GitHub via l'API contents car le dépôt est public (`lib/backupTool.ts`, route
`/copie-de-secours/telecharger`) ; section admin qui relance `.github/workflows/backup_tool.yml`
par `workflow_dispatch` et suit l'exécution — exige `GITHUB_WORKFLOW_TOKEN` dans Vercel, jeton
« fine-grained » limité au dépôt, permission Actions lecture/écriture ; sans lui, bouton désactivé)
`/offline`

**Pointage en direct** (David, 2026-10-04 ; propriétaire et statut à l'heure de chaque match depuis le 2026-10-14) : `/en-direct` (menu Le pool) et deux cartes sur l'accueil
(« Classement — ce soir », « Pointeurs — ce soir », remplacent « Joueurs en action » en saison
régulière). **Non officiel**, rien n'est écrit en base : `app/lib/liveNight.ts` lit les boxscores LNH
de la soirée (date ET de maintenant − 6 h ; soirée d'avant tant qu'aucun match n'est commencé) et
applique `scoring_config` aux joueurs **actifs** ; tous les pointeurs de la LNH sont listés, avec leur
propriétaire. Calcul en cache 45 s (`unstable_cache`, client admin) ; les clients sondent
`/en-direct/donnees` aux 2 minutes pendant les matchs seulement (`components/live/useLiveNight.ts`),
jamais un rechargement de page. LNH indisponible → `error`, jamais des zéros. Les points officiels
restent `player_game_logs`, importés chaque nuit vers 2 h ET par Vercel Cron (voir section 6, « Tâches planifiées »). Lien Marqueur.com (notre pool, suivi
comparatif) : `lib/externalLinks.ts`, carte sur l'accueil et entrée externe du menu Le pool.

**Gardiens partants** (David, 2026-10-16) : `/statistiques/gardiens-partants` (menu Soir de match) et
carte « Gardiens du pool ce soir » sur l'accueil. `app/lib/startingGoalies.ts` lit Daily Faceoff
(`__NEXT_DATA__`, jumelage par nom) et Goaliepost/DobberHockey (rendu Next.js, `externalId` = nhl_id)
au moment de l'affichage, en cache 10 min par source, **rien n'est écrit en base**. Verdict croisé :
Confirmé / Probable / Non confirmé / Sources en désaccord / Non disponible ; une source en panne →
l'autre seule. La page se rafraîchit seule aux 5 minutes (route `donnees`, onglet visible, tant
qu'un match n'est pas commencé).

**Recherche globale de joueurs** (David, 2026-10-01) : champ dans la barre du haut
(`app/components/PlayerSearch.tsx`, actions dans `player-search-actions.ts`), ouvre la fiche
`PlayerSlideOver` par `?joueur=<nhl_id>` ou `?fiche=<id interne>` (prospect sans nhl_id). La
fiche affiche un sommaire du pool (propriétaire, blessure, contrat) en plus des stats LNH.
Bouton « Ajouter à une liste » (`AddToWatchlist.tsx`) : listes du pooler connecté, du type
correspondant au joueur (voir « Mes listes », section 6).

**Bouton « À faire » du pooler** (David, 2026-10-05, ex-indicateur à pastilles du 2026-10-03) :
barre du haut, toujours visible, compteur rouge + panneau latéral — pendant du bouton
« Approbations » de l'admin. `getPoolerTodoAction` (`components/pooler-todo-actions.ts`) renvoie
`items` : retour de LTIR, plafond dépassé (`cap_signing_watch` `flagged`), échanges, ballotage, et
demandes de LTIR en attente (`info`, hors compteur). Calculé en direct, pas un historique de
notifications — y ajouter toute nouvelle chose à faire côté pooler. Les pastilles bleue (échanges)
et orange (ballotage) restent sur « Gestion d'effectifs » dans le menu et sur les onglets
(`app/components/PoolerTodoIndicator.tsx`, `usePoolerTodo.ts`). Ballotage compté en « non lu »
(libérés depuis la dernière visite de l'onglet, date dans le navigateur) + joueurs remportés.

**Simulation pour un autre pooler** (David, 2026-10-13) : sélecteur « Simuler pour » (admin
seulement) en haut de `/simulation` — charge l'alignement et la banque d'un autre pooler, à titre
informatif (pooler sans accès à l'app). Rien n'est écrit ; scénarios masqués (privés, liés au
compte de l'admin). `searchSimulationPlayersAction({ forPoolerId })`, ignoré si non admin.

**Statut « Rec. » dans la Simulation** (David, 2026-11-16) : `PlayerType` inclut `'recrue'`
(banque de recrues, hors masse et hors composition, groupe « Banque de recrues »). Offert
seulement si `SimEntry.bankEligible` : joueur de l'alignement encore protégé (`isRookieProtected`,
calculé dans `loadRosterForSimulationAction`), recrue de la banque, agent libre sous ELC, joueur
reçu d'un autre pooler s'il était protégé chez lui. Sauvegardé dans les scénarios.

**Points depuis le début de saison dans la Simulation** (David, 2026-12-07, demande d'un pooler) :
Alignement de départ (date, référence fixe toujours affichée) et point de départ du simulé choisis séparément (David, 2026-12-07) — simulé à partir du départ, de l'actuel ou vide ; alignement à une date (matin 8 h ET, `loadRosterAtDateAction` —
lignes `pooler_rosters` en vigueur + `statusAtFromEvents()`, même logique que le classement ; défaut
`saison_start_date`) ou vide ; gardé dans les scénarios (`ScenarioData.base`). Chaque joueur affiche ses
points de la saison, tous ses matchs (`seasonPointsByPlayer()`, `lib/standings.ts`, lecture bornée
`player_id`/`season`/`game_type`, seulement les joueurs pas encore lus) ; trois totaux des actifs : départ (à une date),
simulé et alignement actuel (toujours chargé, référence fixe), écart de chacun avec l'actuel (David, 2026-12-07) ;
points réels (`getStandings()`) rappelés dessous. Réservistes, LTIR et banque ne comptent pas. Limite : un
mouvement de pré-saison jamais journalisé fausse l'alignement reconstruit, comme dans le classement.

**Salaires de la saison suivante** (David, 2026-12-12) : sélecteur en haut de `/simulation` (deux onglets,
gardé dans les scénarios) — contrats **déjà signés** seulement (`getSignedCap()`, jamais d'estimé :
sans contrat = 0 $, « RFA à signer »), plafond projeté (`projectedPoolCap()`, `lib/capUtils.ts` ; plafond
actuel s'il n'est pas saisi), protection recrue de la saison suivante (`SimEntry.next`) ; LTIR y reste
par défaut. Mêmes ajouts/retraits pour les deux saisons (`useSimState(…, nextView)`). `/poolers/[id]`, onglet
Masse salariale : joueurs déjà signés par position pour la saison suivante.
**Salaires fictifs** (David, 2026-12-14 ; `simulation/FictionalSalaries.tsx`) : section « Salaires à estimer »,
joueurs de l'alignement simulé sans contrat la saison suivante — 1x, 1,5x, 2x, 3x le salaire actuel ou montant
libre, 0 $ par défaut, en violet. Table unique partagée par les deux panneaux (le montant suit le joueur
échangé), gardée dans les scénarios (`fictionalCaps`) ; un vrai contrat l'emporte toujours. La recherche en
saison suivante propose aussi les joueurs sous contrat cette saison seulement.

**Faits saillants de l'accueil** (David, 2026-10-13) : bandeau sous le logo (`HighlightsBanner`,
`app/page.tsx`) — échanges, signatures (agent libre et remplaçant LTIR) et ballotage des 7 derniers
jours, 4 au maximum ; mêmes icônes de couleur dans « Activité du pool ». Type de chaque ligne
(`ActivityKind`) posé par `describeChange()`/`summarizeTransaction()`.

**Bouton « Approbations »** (David, 2026-10-01) : barre du haut, admin seulement
(`app/components/AdminApprovalsPanel.tsx`) — compteur + panneau latéral pour approuver les
transactions entre poolers et les demandes de LTIR depuis n'importe quelle page, et voir les
ballotages bloqués. Réutilise les composants de `/admin/effectifs?tab=approbation`, qui reste en place.

**Analytique** (David, 2026-10-01 — d'abord admin seulement, ouvert à tous le même jour) :
`/analytique/stats-avancees` (stats avancées MoneyPuck, `player_advanced_stats`, patineurs et
gardiens par saison et situation) et `/analytique/analyse` (outil d'analyse croisée : stats
MoneyPuck × salaire/âge/propriétaire, nuage de points à deux mesures au choix + écart à la
tendance ; patineurs ou gardiens, `?type=gardiens` ; vue « Évolution » = même mesure à la
saison précédente). Calcul des mesures partagé avec la fiche joueur (tableau « Stats avancées par
saison ») dans `app/lib/advancedMetrics.ts` — y ajouter toute nouvelle mesure, jamais dans une page.
`/analytique/trios` (2026-10-02) : trios, paires, gardiens et unités d'avantage/désavantage
numérique actuels par équipe (`team_line_combos`, source Daily Faceoff, `app/lib/lineCombos.ts`) ;
la fiche joueur en tire une ligne « Utilisation ». Sous l'alignement : performance des
combinaisons réellement jouées à 5 contre 5 (`line_advanced_stats`, MoneyPuck `lines.csv`, importé
par `import_advanced_stats.py`). `/admin/stats-avancees` et `/admin/analyse` sont des redirections.
`/planification` (sondage type Doodle pour une rencontre — vue pooler : ses disponibilités,
le résumé, le babillard propre au sondage ; notifie les admins par push à chaque
soumission/commentaire). Gestion (créer le sondage, ajouter/retirer des dates) sur
`/admin/planification`, pas sur `/planification` elle-même.
`/babillard` (babillard **global** — communications publiées par l'admin pour tout le pool,
commentables par les poolers ; notifie les poolers abonnés aux push à chaque nouvelle
communication, et les admins à chaque commentaire — distinct du babillard de `/planification`
ci-dessus). Publication réservée à l'admin, sur `/admin/communaute?tab=babillard`.
`/repechage-agents-libres` (tableau de bord partagé du repêchage des agents libres pré-saison
— vue de chaque pooler : masse salariale, alignement dépliable de n'importe qui, badge
`isOverLimits`, file d'attente/tour/chronomètre indicatif, "Activité récente" (signatures ET
libérations pré-saison confondues), et un panneau personnel "Mon alignement" à deux onglets :
**Actuel** — libre-service réel depuis le 2026-09-06 (`repechage-agents-libres/actions.ts`,
`submitSelfServiceAction`) : basculer un joueur actif↔réserviste, le libérer, activer/libérer
une recrue de sa propre banque — restreint à ses propres joueurs, désactivé dès que
`season_started=true` (place alors à `/gestion-effectifs`) ; et **Simulation** (ex-"Bac à
sable", renommé le 2026-09-18 pour cohérence avec `/simulation`) — simulation
locale non sauvegardée, pour tester l'ajout d'un agent libre pas encore signé (toujours actif,
peu importe la phase, aucune écriture serveur). La signature réelle d'un agent libre (pendant
son tour) reste admin-only, peu importe où l'admin la déclenche — panneau admin rétractable de
cette page (voir plus bas) ou `/admin/init?tab=presaison` (`ComplianceCard`, redevenu un
suivi en lecture seule le 2026-09-06 — les anciens boutons Libérer/Changer type y faisaient
double emploi avec le libre-service ; `/admin/transactions` reste le filet de sécurité pour
agir au nom d'un pooler). Rafraîchissement automatique — `AutoReload`,
`app/components/AutoReload.tsx`, composant partagé avec `/repechage-recrues`. État "à qui le
tour" persisté dans `presaison_draft_state` (section 4), remplace l'ancien état 100% local de
`PresaisonManager.tsx` — survit à une navigation de l'admin vers `/admin/transactions` (ex:
traiter un échange) et retour.

**Tour du pooler pendant un repêchage (David, 2026-10-02)** — sur `/repechage-agents-libres` et
`/repechage-recrues` : bandeau du tour collé en haut (`sticky top-14`), gros chrono (agents
libres), fenêtre « C'est ton tour ! » une fois par tour (`app/components/YourTurnPrompt.tsx`,
drapeau localStorage), et `app/components/TurnWatcher.tsx` qui sonde une empreinte de l'état
toutes les 10 s et ne recharge la page que si le tour a changé — AutoReload garde son intervalle
long (5 min / 60 s) comme filet.

**Panneau admin rétractable sur `/repechage-agents-libres` (David, 2026-09-08)** — David
trouvait confus de devoir jongler entre cette page et `/admin/init?tab=presaison` pour gérer
son propre alignement (l'admin est aussi un pooler). `AdminPanel.tsx`
(`repechage-agents-libres/AdminPanel.tsx`), visible seulement si `me.isAdmin`, replié par
défaut, porte maintenant tout le contrôle admin directement ici : phase de libération, ordre
du repêchage, tour de repêchage en cours (signature d'agent libre, Passer, chrono), et Zone de
test (Réinitialiser le repêchage) — réutilise les mêmes Server Actions que
`/admin/init?tab=presaison` (`DraftOrderEditor`/`FreeAgentSigner` extraits en composants
partagés, `admin/presaison/DraftOrderEditor.tsx` et `FreeAgentSigner.tsx`), aucune logique
dupliquée. **`/admin/init?tab=presaison` reste pleinement fonctionnelle, inchangée** — filet
de sécurité volontaire (David), et seule option pour préparer une saison pas encore activée
(le panneau de `/repechage-agents-libres` ne lit que la saison régulière active). La carte
"Pré-saison" du hub `/admin/nouvelle-saison` pointe désormais vers `/repechage-agents-libres`
plutôt que vers l'ancienne page.

**Phase "libération de joueurs"** — `presaison_draft_state.release_phase_open`, **fermée par
défaut** (l'admin l'ouvre explicitement, jamais l'inverse — premier bouton visible = "Ouvrir
la libération de joueurs"), distincte du repêchage AL lui-même. Tant qu'ouverte, libérer
n'importe quel joueur signé est permis en libre-service comme décrit plus haut, y compris
depuis la Simulation (voir plus bas). L'admin la ferme (bandeau du panneau admin ci-dessus,
`setReleasePhaseAction`) une fois que tout le monde a ajusté sa masse salariale — à partir de
là, "Libérer des joueurs" (vétérans) disparaît de `/repechage-agents-libres`, mais
actif↔réserviste et activer/libérer une recrue de banque restent toujours permis (jamais
gatés par cette phase), tout comme la Simulation. `submitSelfServiceAction` revalide côté
serveur (le `player_type` réel en base, pas l'état client) : une libération n'est bloquée que
si le joueur visé n'est pas une `recrue`. "Démarrer le repêchage"
(`startPresaisonDraftAction`) reste désactivé — client et serveur — tant que la phase est
ouverte.

**Transition entre les tours du repêchage AL — toujours manuelle** (David, 2026-09-08) :
le chrono est purement indicatif, rien ne se passe automatiquement à 00:00 — l'admin doit
cliquer "Passer" ou attendre une signature réussie. Volontairement manuel : un auto-passage à
0 risquerait de sauter un pooler à cause d'un simple délai réseau. Le panneau admin
(`AdminPanel.tsx`, `repechage-agents-libres`) s'ouvre désormais automatiquement dès qu'un tour
est actif au chargement de la page (`expanded` initialisé à `draftState.is_active`) — avant,
il fallait deviner qu'il fallait le déplier pour trouver le formulaire de signature.

**Comportement de "Passer" — configurable (David, 2026-09-08, ⚠ pas encore commité/migré, voir
SUIVI_PROJET.md session 2026-09-08 suite 11)** — `presaison_draft_state.pass_skip_one`
(BOOLEAN, défaut `false`), choisi par l'admin avant de démarrer le repêchage (sélecteur dans
"Ordre du repêchage", `AdminPanel.tsx` et `PresaisonManager.tsx`) :
- `false` (défaut) : "Passer" remet le pooler courant en fin de file — il attend que tout le
  monde ait joué avant de rejouer.
- `true` : "Passer" le réinsère juste après le pooler suivant (`[next, current, ...rest]`),
  sans attendre tout le monde.
- Une signature réussie va **toujours** en fin de file, peu importe ce réglage — décision
  volontaire (confirmée avec David) : pas de pénalité réduite pour quelqu'un qui vient de
  signer. `advancePresaisonQueueAction(saisonId, isPass)` — `isPass=true` seulement pour un
  vrai clic "Passer", `isPass=false` (ou omis) pour une signature.
- **Avancement idempotent (David, 2026-10-03)** : `advancePresaisonQueueAction(saisonId, isPass,
  expectedCurrentId)` ne fait rien si la tête de file n'est plus `expectedCurrentId` — un double
  clic sur « Passer » (ou un clic répété pendant une lenteur de la base) sautait un pooler et
  décalait toute la file. Tout nouvel appelant doit passer le pooler dont c'était le tour.

**Pause du chrono (David, 2026-09-08)** — `pausePresaisonTimerAction`/
`resumePresaisonTimerAction` (`admin/presaison/actions.ts`), sans nouvelle colonne :
`turn_started_at=null` pendant que `is_active=true` sert de signal "en pause", avec
`turn_duration_seconds` gelé au nombre de secondes qui restaient. Reprendre remet juste
`turn_started_at=now()`. Affiché dans les 3 endroits qui montrent le chrono (`AdminPanel.tsx`,
`AgentsLibresDashboard.tsx` — badge "⏸ En pause" pour tous, pas juste l'admin —, et
`PresaisonManager.tsx`). `adjustPresaisonTimerAction` a aussi un bouton "-30s" en plus de
"+30s" (la fonction acceptait déjà un delta négatif, seul le bouton manquait).

**Déclaration "mon alignement est prêt" (David, 2026-09-08)** — table `presaison_pooler_ready`
(`pool_season_id, pooler_id, ready_at` — absence de ligne ou `ready_at` NULL = pas prêt).
Chaque pooler confirme lui-même, depuis `/repechage-agents-libres` (bouton dans "Mon
alignement", `setReadyAction`), avoir placé ses actifs/réservistes comme il le veut — une
intention, pas un calcul, distincte de la conformité 12/6/2 + cap. Remise à zéro
**automatiquement** dès que `submitSelfServiceAction` s'exécute avec succès (tout changement
réel invalide la déclaration précédente). "Démarrer la saison" (`/admin/nouvelle-saison`,
`checkSeasonConformity`, `app/lib/seasonConformity.ts`) exige maintenant les deux : conformité
ET déclaration "prêt", pour tout le monde — un pooler pas encore prêt apparaît dans la liste
des non-conformes avec le motif "Alignement pas encore déclaré prêt par le pooler". Tant que
"Démarrer la saison" n'est pas cliqué, le libre-service reste réutilisable à volonté, peu
importe la phase.

**Déclarer prêt au nom d'un pooler + délai d'ajustement de 48h (David, 2026-09-21)** — pour
débloquer "Démarrer la saison" sans attendre indéfiniment qu'un pooler se connecte, l'admin
peut cliquer "Déclarer prêt en son nom" (`DemarrerSaisonCard.tsx`, `/admin/nouvelle-saison`, à
côté de chaque motif "pas encore déclaré prêt") — `setPoolerReadyByAdminAction`
(`repechage-agents-libres/actions.ts`) marque `presaison_pooler_ready.declared_by_admin=true`
et notifie le pooler par push. En échange, ce pooler garde 48h après le vrai démarrage
(`pool_seasons.season_started_at`, horodatage réel distinct de `saison_start_date` — la date
calendaire configurée à l'avance) pour ajuster librement actif↔réserviste
(`submitBatchAction`, `gestion-effectifs/actions.ts`) sans la contrainte stricte 12/6/2 ajoutée
le 2026-09-20 — **seulement** pour un lot qui ne contient QUE des `change_status` entre actif
et réserviste (jamais pour une libération, une signature, un LTIR ou une remise en banque, qui
restent soumis aux règles normales dès le démarrage). `declared_by_admin` est remis à `false`
dès que le pooler déclare "prêt" lui-même (`setReadyAction`) — une fois qu'il a vraiment
confirmé, le filet de sécurité n'a plus lieu d'être.

**Simulation soumettable (David, 2026-09-08, onglet renommé "Bac à sable" → "Simulation" le
2026-09-18)** — dans `MonAlignement` (onglet Simulation de `/repechage-agents-libres`), les
retraits testés (`removed`, joueurs déjà possédés) peuvent
être soumis pour vrai via un bouton "Soumettre la libération (N)"
(`handleSubmitSandboxReleases`, nom interne inchangé) — même `action_type='release'` et même
garde-fou de phase que le flux "Libérer des joueurs" de l'onglet Actuel, juste une seconde
porte d'entrée après avoir exploré l'impact salarial dans la Simulation. Les agents libres
ajoutés (`added`) restent en revanche une simulation pure, jamais soumissibles — signer un
agent libre reste réservé à l'admin pendant le tour du pooler ; seul le retrait de joueurs
déjà possédés peut être soumis.
Depuis le 2026-09-08, la Simulation permet aussi d'ajouter une recrue de sa propre banque
(`addedRecrueIds`) pour voir l'impact réel sur la masse (contrairement à un agent libre, une
recrue est déjà signée — son `cap_number` est réellement déduit dans la simulation, pas juste
indicatif) ; reste une simulation, pas soumissible (l'activation réelle passe par "Activer ou
libérer une recrue" dans l'onglet Actuel).

**Charger un scénario de `/simulation` dans la Simulation du hub (David, 2026-10-02)** — menu en
haut de l'onglet Simulation (`loadScenarioForSandboxAction`) : reprend les retraits, agents libres
ajoutés et recrues ajoutées d'un scénario sauvegardé ; les statuts réserviste/LTIR ne sont pas
repris, un joueur devenu indisponible est écarté et signalé. Reste une simulation, rien n'est écrit.

**LTIR et recrues de banque dans `/repechage-agents-libres` (David, 2026-09-28)** — l'alignement
déplié de chaque pooler montre sa banque (`PoolerCapInfo.bank`) et les blessures
(`RosterEntry.injury`) ; l'admin peut y activer une recrue, mettre un actif **admissible** sur
LTIR et l'en sortir (`handleAdminSetType` → `submitTransactionAction`). Le pooler, lui, fait une
**demande** de LTIR depuis Mon alignement (même `ltir_requests` qu'en saison, approbation admin).

**Libérer au nom d'un pooler, depuis `/repechage-agents-libres` (David, 2026-09-08)** — chaque
ligne de l'alignement déplié (`PoolerCard`, "Voir l'alignement de X") a maintenant un bouton
✕ admin-only qui appelle `submitTransactionAction` (`action_type='release'`,
`from_pooler_id=` ce pooler) — même notes `'Ajustement pré-saison'` que le libre-service, capté
par "Activité récente", jamais annulé par "Réinitialiser le repêchage" (Zone de test). Sert de
filet de sécurité pour les tests et pour un pooler qui ne peut pas se connecter pendant le
pool — contourne volontairement la phase de libération (comme tout `/admin/transactions`,
l'admin n'est jamais bloqué par les garde-fous du libre-service).

Corrige au passage un bug où l'UI affichait "Repêchage terminé" dès le premier clic sur
"Démarrer" si personne n'avait encore d'espace cap (aucun pooler n'avait pourtant eu son
tour) — `startPresaisonDraftAction` ne marque plus `ended_at` dans ce cas, il retourne une
erreur ; et un second où le bloc "Ordre du repêchage" disparaissait complètement dès qu'un
repêchage précédent était marqué terminé (`isDraftDone`), avec un bouton "Recommencer"
redondant dont l'erreur ne s'affichait nulle part — fusionné en un seul bouton
"Démarrer/Relancer le repêchage", toujours visible avec l'éditeur d'ordre tant que le
repêchage n'est pas activement en cours.

**Menu pooler (`Navbar.tsx`) — refonte en sidebar le 2026-09-23 (David, suite à un retour de
pooler : regroupements/libellés horizontaux pas clairs). Historique des menus horizontaux
(2026-08-30 → 2026-09-14) ci-dessous pour mémoire, remplacé par l'arborescence latérale
décrite juste après.**

**Architecture sidebar (David, 2026-09-23)** — barre du haut minimale et fixe (`sticky top-0`,
logo + installer PWA + avatar compte), sidebar de navigation séparée : persistante à gauche en
desktop (`<aside className="hidden md:block fixed top-14 left-0 bottom-0 w-64">`,
`layout.tsx` compense avec `md:pl-64` sur le contenu), tiroir superposé en mobile (glisse
depuis la gauche, backdrop, ouvert par le hamburger de la barre du haut). Les deux réutilisent
le même composant `NavTree`/tableau `NAV_GROUPS` (source unique — l'ancien menu dupliquait une
liste desktop et une liste mobile séparées, source d'oublis). Chaque section est un groupe
repliable (arborescence, pas tout déplié d'un coup) ; le groupe contenant la page courante se
déplie automatiquement au chargement et après chaque navigation, le reste reste replié tant
qu'on ne clique pas dessus.

**Groupes affinés le 2026-09-23 (suite) — David a proposé un principe d'organisation plus
net après avoir vu le premier jet ci-dessus : regrouper par "à qui ça appartient / qui
contrôle quoi" plutôt que par "consultation vs action". Effet secondaire utile : ça sépare
enfin le Repêchage interne (mécanique propre au pool) du Classement pré-repêchage/Repêchage
LNH (référence sur le vrai repêchage LNH), qui étaient mélangés sous "Recrues" alors que ce
sont deux natures de contenu différentes.**

| Section | Contenu |
|---|---|
| Mon équipe (nouveau nom de groupe — le lien "Mon alignement", ex-"Mon équipe", garde son nom de page inchangé depuis le renommage plus haut le même jour) | Mon alignement · Gestion d'effectifs · Simulation · Mes listes (ajouté le 2026-09-27) — "ce qui m'appartient / que je contrôle" |
| Le pool | Classement · Tous les alignements (ex-"Équipes") · Meilleurs joueurs disponibles (2026-10-05) · Marché des échanges (2026-10-03) · Journal des activités (ex-« Journal des transactions », renommé le 2026-10-17, route `/journal-transactions` inchangée) · Tableau d'honneur (2026-11-29) — les liens Marqueur ont été retirés du menu le 2026-10-17 — "ce qui concerne les autres poolers". Le groupe "Classement du pool" a été retiré le 2026-09-30 (David) : un seul lien Classement, avec un sélecteur Quotidien / Saison complète (défaut) / Mensuel / Hebdomadaire en haut de la page (`app/classement/PeriodSelector.tsx`, routes `/classement`, `/classement/mensuel`, `/classement/hebdomadaire` inchangées ; `/classement/quotidien?jour=` ajouté le 2026-10-25 — points officiels d'une journée, hier par défaut ; sur l'accueil, `DailyStandingsCards` remplace les cartes du pointage en direct dès que la soirée est terminée ET importée ; bouton « Global | Par position » au-dessus du tableau, 2026-10-21 : totaux attaquants/défenseurs/gardiens par pooler, `app/classement/PositionSummaryTable.tsx`, simple addition des `PlayerContrib` déjà chargés, choix gardé dans le navigateur ; colonnes « Écart » Δ1 (retard sur le premier) et Δ↑ (retard sur le pooler juste devant), 2026-11-30, dans `components/SummaryTable.tsx` et `PositionSummaryTable.tsx` — calculées à l'affichage, selon la colonne triée en vue Par position) |
| Soir de match (2026-10-16) | En direct · Gardiens partants · Trios et paires (sorti d'Analytique) — ce qu'on consulte avant et pendant les matchs ; famille `soir-de-match` (lune, jaune) aussi sur les cartes « Pointage de la soirée » et « Gardiens du pool ce soir » de l'accueil |
| Calendrier LNH (lien autonome, ex-sous-item de "Statistiques", sorti le 2026-09-23 (suite) — entre Le pool et Statistiques) | Le résumé personnel "mes joueurs cette semaine" a été extrait dans un onglet séparé sur `/poolers/[id]`, voir ci-dessous — cette page ne garde que la navigation jour par jour |
| Statistiques (ex-partie de "LNH") | LNH · Projections · AHL |
| Analytique (ajouté le 2026-10-01) | Statistiques avancées · Outil d'analyse (Trios et paires déplacé dans Soir de match le 2026-10-16) |
| Blessures | Lien autonome (plus regroupé sous "LNH", qui cachait la page selon le retour du pooler) |
| Contrats LNH | Lien autonome (ex-sous-item de "LNH") |
| Prospects LNH (ex-"Recrues", réduit) | Classement pré-repêchage · Repêchage LNH — référence sur le vrai repêchage LNH, rien de propre au pool |
| Repêchage annuel des poolers (nouveau groupe, « des poolers » ajouté le 2026-09-25 pour le distinguer du repêchage LNH) | Repêchage des recrues (ex-"Repêchage interne", renommé le 2026-09-23 pour cohérence avec le `<h1>` de la page, qui disait déjà "Repêchage des recrues") · Signatures des agents libres — "notre repêchage annuel", regroupe les deux rituels séquentiels de pré-saison (repêcher les recrues, puis signer les agents libres) |
| Communauté (scindé de "Ressources", trop vague) | Babillard · Planification |
| Aide (scindé de "Ressources") | Aide & Règlements · À propos · Copie de secours (ajouté le 2026-09-30) |
| Admin (admin seulement) | Deux sous-groupes inchangés : Opérations courantes · Mise en place saisonnière |

**Historique horizontal (2026-08-30 → 2026-09-14, remplacé) :** dropdowns Alignements ·
Classement · LNH (Statistiques/Calendrier/Contrats regroupés) · Recrues (incluait alors
Repêchage interne) · Ressources (Babillard/Planification/Aide regroupés) — c'est justement ce
regroupement "LNH"/"Ressources"/"Recrues" que le retour du pooler a identifié comme peu clair,
d'où la scission en groupes plus fins ci-dessus.

**"Repêchage agents libres" déplacé d'Recrues vers Alignements, renommé "Signatures des
agents libres" (David, 2026-09-14) — puis vers "Repêchage annuel" le 2026-09-23 (voir
ci-dessus)** — repositionné une première fois une fois `/repechage-agents-libres` devenu, avec
le libre-service pré-saison, un vrai outil de gestion d'alignement plutôt qu'un simple
repêchage. Route (`/repechage-agents-libres`), noms de fonctions et de tables
(`presaison_draft_state`, etc.) inchangés à travers tous ces déplacements — seul le
regroupement/libellé visible (menu, titre de page `<h1>`) a changé, pour éviter un chantier de
renommage profond à faible valeur pour des changements qui ne touchent que l'affichage.

**Onglet Alignement de `/poolers/[id]` (David, 2026-10-18)** : colonne « Aujourd'hui » (`vs`/`@`
adversaire + heure ET, « En cours », « Terminé », sans score) tirée de `schedule7` déjà chargé ;
lignes colorées par statut (`ROW_STYLE`, `PoolerPageTabs.tsx`) — réserviste ambre, LTIR rouge,
PARTI gris atténué.

**Onglet "Prochains matchs" sur `/poolers/[id]` (David, 2026-09-23)** — 5ᵉ onglet ajouté
(Alignement/Masse Salariale/Recrues/Historique existants + celui-ci), ex-onglet "Analyse" de
`/calendrier` : combien de matchs jouent les joueurs actif/réserviste/recrue d'un alignement
dans les prochains jours (horizon 2-7J réglable, filtre par type de joueur, code couleur
vert/bleu/gris). Fonctionne pour **n'importe quel pooler affiché**, pas seulement l'utilisateur
connecté — utile pour évaluer l'horaire de quelqu'un avant un échange. Logique extraite dans
deux fichiers partagés pour éviter la duplication :
- `app/lib/nhlWeeklySchedule.ts` — fetch de l'API NHL publique (`fetchWeek`/`fetchSchedule7`,
  fenêtre glissante des 7 prochains jours), `todayET()`/`addDays()`, et
  `fetchOrgPlayersForPooler()` (actif/réserviste/recrue d'un pooler pour une saison, pas les
  LTIR qui ne jouent pas).
- `app/components/UpcomingGamesAnalysis.tsx` — le composant d'affichage (grille de joueurs +
  compteur de matchs), extrait tel quel de l'ex-`AnalyseTab` de `/calendrier`.

`/calendrier` (`CalendrierClient.tsx`) n'a donc plus qu'un seul onglet (Matchs) — la barre
d'onglets y a été retirée en même temps que l'onglet Analyse, devenue inutile pour un seul
onglet. `page.tsx` de `/calendrier` ne calcule plus `schedule7`/`allOrgPlayers` (utilise le
`fetchWeek()` partagé pour sa propre navigation jour par jour, indépendante de la fenêtre
glissante de 7 jours).

**`/transactions` renommé `/journal-transactions` le 2026-09-01** (David) : c'est un historique
en lecture seule (aucune saisie pooler), et le nom "Transactions" était réservé pour un futur
outil où les poolers proposeraient eux-mêmes des transactions (avec approbation admin) — pas
encore construit. Distinct de `/admin/transactions` (outil admin, inchangé).

Pool Séries (`/gestion-series`, `/classement-series`, `/resultats`) retiré de la nav pooler le
même jour — route et code conservés, plus atteignable que par URL directe (le pool ne fait
habituellement pas de séries, même traitement que `/admin/series` le 2026-08-28). La prop
`newPlayoffActive`/`initialNewPlayoffActive` (calculée dans `layout.tsx` à partir de
`pool_seasons.is_playoff`) a été supprimée avec le bloc de nav qui l'utilisait.
Ressources était pensé comme un point de départ ; le babillard global (`/babillard`, section 4
et ci-dessous) y a été ajouté le 2026-09-02. Une vraie documentation des outils/guide
d'utilisateur pourrait encore s'y ajouter plus tard — chantier de contenu séparé, pas encore
construit.

Dans la même veine, les onglets `Pool Séries` et `Pointage Séries` de
`/admin/pool?tab=config` (`ConfigTabsClient.tsx`) sont masqués depuis le 2026-08-31 —
formulaires (`PlayoffConfigForm`, `ScoringConfigSeries`) et logique conservés dans le code,
simplement retirés de la liste `TABS` affichée. Pas de route séparée ici (état local du
composant, pas de `?subtab=`), donc pas d'accès par URL directe comme pour `/admin/series` —
à réintroduire dans `TABS` le jour où une saison séries est de nouveau préparée.

**Admin — pages hub avec onglets (`?tab=`), pas de routes à plat :**

| Hub | Onglets (`?tab=id` → label) |
|---|---|
| `/admin/pool` | `poolers` Poolers (colonne « Notifications » : push + nombre d'appareils, ou courriel — `push_subscriptions`, 2026-11-16) · `config` Configuration (sous-onglets `Saisons` / `Général` / `Pointage Saison` — `Général` = ex-"Pool Saison", renommé le 2026-09-01 ; y sont aussi les chronos de repêchage, le délai du ballotage et les seuils du badge « Scratch », `ScratchSettingsForm.tsx`) |
| `/admin/communaute` | `communication` Communication (feedback + notifs, filtrables par type — `NotificationsList.tsx`, type déduit du titre : tout nouveau titre de `sendPushToAdmins` s'ajoute à `KINDS` ; « Mouvements » = lots soumis par un pooler, `lib/adminRosterNotice.ts`, jamais pour un admin qui agit ; « Ballotage » = résumé à l'attribution et ballotage bloqué) · `babillard` Babillard (publier/supprimer des communications, ajouté le 2026-09-02) · `suivi` Suivi (activité) · `planification` Planification (sondage type Doodle, admin) |
| `/admin/init` | `rosters` Rosters initiaux · `recrues` Banque de recrues · `choix` Choix de repêchage (← réassigner le propriétaire d'un pick échangé hors-app) — réglages one-shot déjà en place pour la saison courante |
| `/admin/effectifs` | `mouvements` Mouvements · `transactions` Transactions · `approbation` Approbation (transactions entre poolers en attente, `TradeApprovalManager.tsx` — onglet ajouté le 2026-09-21) · `journal` Journal complet (tous les lots de `transactions` de la saison, filtres dates/auteur/pooler/type par `?du=&au=&auteur=&pooler=&type=` ; auteur : `created_by` admin → Admin, sauf demande de LTIR approuvée → Pooler ; échange → Pooler ; lot Gestion/Ballotage sans `created_by` → Admin (changed_by vide quand l'admin agit) ; autre sans auteur → Automatique — `journal-complet-actions.ts`, 2026-12-11) · `historique` Historique (saisie historique manuelle — reconstruction seulement, `hist_%`) · `corrections` Corrections (lots de Gestion d'effectifs/ballotage déjà faits par un pooler : changer la date, le statut d'un joueur, ou annuler le lot — voir section 6) · `conformite` Conformité cap (joueurs sans contrat, cap simulé) · `marqueur` Marqueur (écarts avec notre pool sur Marqueur.com, 2026-10-05) |
| `/admin/donnees` | `pipeline` Pipeline salaires/contrats/repêchages (« Salaires modifiés » — alertes `contract_change_alerts` avec bouton Vu, 2026-10-26 ; mises à jour automatiques ; doc ; `PlayerMerge`) · `prospects` Classement des prospects |
| `/admin/series` | pas d'onglets — vue unique (avancement des séries), message si aucune saison séries active. Retiré du dropdown Admin le 2026-08-28 (ne servait qu'aux tests, pas d'usage normal du pool des séries) — route et code conservés, toujours atteignable directement par URL. Depuis le 2026-08-30, également retiré du sous-menu "Pool Séries" côté pooler (voir ci-dessous) — plus aucun point d'entrée dans la nav, seulement l'URL directe |

`/admin/pool` et `/admin/communaute` (2026-09-01) : `/admin/pool` regroupait auparavant les 5
onglets Poolers/Configuration/Communication/Suivi/Planification, mais les deux premiers
(structurel — qui est dans le pool, les règles) et les trois derniers (opérationnel — parler
aux poolers, suivre l'activité) n'avaient plus de logique commune, juste de l'historique.
Séparés en deux hubs (David) — le dropdown Admin remonte de 6 à 7 entrées, compromis accepté
délibérément (à l'inverse de la consolidation du 2026-08-28, jugée moins importante ici que la
cohérence du regroupement). Contenu de chaque onglet inchangé, juste déplacé.

**Dropdown Admin réordonné le 2026-09-01** en deux sections (`Navbar.tsx`) : "Opérations
courantes" (Gestion des effectifs · Communauté · Gestion du pool · Mise à jour de données,
utilisés en continu) puis "Mise en place saisonnière" (Nouvelle saison · Initialisation ·
Repêchage recrues, utilisés seulement lors d'une transition). Même principe que le
regroupement consultation/action côté pooler (Alignements).

`/admin/init` a un 4ᵉ onglet valide non affiché dans sa barre d'onglets : `presaison`
(Pré-saison — ELC, libérations, repêchage des agents libres). Ce n'est plus un réglage
"déjà fait" pour la saison courante mais une étape récurrente à chaque transition — reste
accessible uniquement via `/admin/init?tab=presaison&saisonId=...`, lien fourni par le hub
`/admin/nouvelle-saison`.

Les onglets de `/admin/init` (y compris `presaison`) acceptent tous un `&saisonId=`
(sélecteur `SaisonSelectNav`, `app/app/admin/init/SaisonSelectNav.tsx`, même composant que
`/admin/repechage`) — pas limités à la saison active, pour permettre de préparer une saison
à l'avance avant de l'activer. Quand `/admin/init` ou `/admin/repechage` sont ouverts avec un
`saisonId` valide (donc depuis le hub), un lien "← Retour à Nouvelle saison"
(`app/components/AdminHubBackLink.tsx`) s'affiche en haut de page pour revenir choisir
l'étape suivante sans repasser par le menu Admin.

`/admin/planification` (gestion du sondage — créer/réinitialiser, dates candidates) est depuis
le 2026-08-28 une redirection volontaire vers `/admin/communaute?tab=planification` (mise à
jour le 2026-09-01, voir ci-dessus), même pattern que `/admin/joueurs` et `/admin/draft-center`
ci-dessous — la page publique `/planification` (vue pooler) n'est pas affectée.

**Hub du repêchage des recrues (David, 2026-10-02)** — `/repechage-recrues` sert aux poolers
(lecture seule) ET à l'admin (tableau modifiable, ordre, zone de test), comme
`/repechage-agents-libres` ; `/admin/repechage` n'est plus qu'une redirection vers lui. Le lien
« Repêchage recrues » du menu Admin a été retiré (doublon) : le hub s'ouvre par « Repêchage annuel
des poolers » ou par le hub Nouvelle saison. Bouton
« Démarrer le repêchage » + chrono indicatif (`RookieTurnBanner.tsx`, état sur
`pool_seasons.rookie_draft_*`, notification push au pooler dont c'est le tour). Enregistrer une
sélection ne change pas le tour : l'admin clique « Confirmer » (`confirmRookiePickAction`, le
choix devient officiel) pour passer au pooler suivant. Pas de
rechargement automatique pour l'admin. Durées des deux chronos de repêchage :
`app_settings.rookie_draft_turn_seconds` / `presaison_turn_seconds` (120 s par défaut), réglées
dans Configuration → Général (`app/lib/draftTimers.ts`).

Zones de test (David, 2026-10-02) : « Réinitialiser le repêchage des recrues » en bas du hub
`/repechage-recrues` (`resetRookieDraftAction`) et « Réinitialiser le repêchage » des agents libres
(Panneau admin de `/repechage-agents-libres`, `resetPresaisonDraftAction`) — tous deux refusés
côté serveur dès que `season_started=true`.

Repêchage annuel en direct (tableau de sélection) : route à part `/admin/repechage`
(pas un onglet — lien direct dans la Navbar), distinct de l'onglet `/admin/init?tab=choix`
qui ne sert qu'à réassigner un pick déjà existant.

**Transition des rosters (`transitionSeasonAction`, `admin/config/actions.ts`)** — copie les
actifs de la saison source vers la saison cible ; **refusée si la saison cible contient déjà des
lignes `pooler_rosters`** (David, 2026-09-26 — sinon mélange silencieux avec un contenu
existant, ex: tests en staging). Staging : vider d'abord avec
`python_script/reset_saison_staging.py <saison> --apply`.

`/admin/nouvelle-saison` : route à part (lien dans le dropdown Admin), hub orchestrateur qui
séquence dans l'ordre recommandé les étapes de préparation d'une saison à venir — transition
des rosters (`/admin/pool?tab=config`) → **activer la saison** → choix de repêchage →
repêchage des recrues → pré-saison (activer/libérer ses recrues de banque, libérations, repêchage des
agents libres, tout déjà intégré dans `PresaisonManager`) → **démarrer la saison** (dernière
étape). Chaque carte affiche un résumé en lecture seule (compteurs) et un lien qui
pré-sélectionne la saison choisie via `?saisonId=` sur l'outil existant — aucune logique
métier dupliquée, juste une orchestration/navigation, sauf la dernière carte (voir ci-dessous).
Remplace le contenu détaillé du panneau "Guide admin" (`AdminGuidePanel.tsx`), qui pointe
maintenant simplement vers ce hub.
L'ex-étape « Banque de recrues » (`/admin/init?tab=recrues`) a été retirée du hub le 2026-09-28
(David) — redondante avec le repêchage, la transition, l'activation auto des protections expirées
et le libre-service des poolers ; la page reste accessible comme filet de sécurité admin.

**Activer vs démarrer — deux bascules distinctes** (David, 2026-08-31, voir aussi section 6) :
`is_active` (`activateSeasonAction`, `admin/config/actions.ts`) rend la saison consultable par
tous les poolers (alignements, classement, calendrier, banque de recrues) — déplacé tôt dans
la séquence pour que ce soit possible pendant que l'admin finit la pré-saison.
`pool_seasons.season_started` (nouvelle colonne) ne bascule qu'au clic sur "Démarrer la
saison" (dernière carte du hub, `DemarrerSaisonCard.tsx` + `nouvelle-saison/actions.ts` →
`demarrerSaisonAction`) — bloque si un pooler n'est pas conforme (12/6/2 actifs exactement,
min. 2 réservistes, cap — `app/lib/seasonConformity.ts`), sinon assigne `added_at` = date
réelle de début de saison à tous les actifs d'un coup et bascule `season_started=true`. Tant
que `season_started=false` : `/gestion-effectifs` reste fermé aux poolers (admins non
affectés), et les mutations pré-saison (`submitTransactionAction`, `PresaisonManager`) ne
valident ni ne journalisent rien — même philosophie "sans historique" que Mode init/Banque de
recrues (voir section 6).

`/admin/communaute?tab=planification` gère le sondage `/planification` — créer/réinitialiser
le sondage, ajouter/retirer des dates candidates. Le toggle "Mode avant-première" qui s'y
trouvait (masquait le reste de la Navbar pour les poolers avant que la rencontre soit
planifiée) a été retiré du code le 2026-09-02, David ayant confirmé ne plus s'en servir —
`app_settings.nav_planification_only` n'existe plus (colonne supprimée). Route à part jusqu'au
2026-08-28 (voir `/admin/planification` ci-dessus, désormais une redirection).

`/admin/joueurs`, `/admin/draft-center` et `/admin/planification` sont des redirections
volontaires vers les onglets équivalents de `/admin/pool` ou `/admin/donnees` (compat liens
existants) — pas des pages à part entière.

---

## 6. Contraintes techniques

**Convention — date historique d'un mouvement de roster :**
- Plusieurs interfaces permettent de saisir un mouvement (ajout/retrait/échange) à une date
  passée plutôt qu'à `now()` : `/gestion-effectifs` (admin, checkbox "Forcer une date
  effective" → `forcedDate`), `/admin/transactions` (`transactionDate`), `/admin/historique`,
  `adminInitRosterAction` (mode init, basé sur `saison_start_date`).
- **Règle obligatoire** : la date choisie doit être propagée à `pooler_rosters.added_at` /
  `removed_at` (et `roster_change_log.changed_at` si applicable) — PAS seulement à un champ
  d'affichage comme `transactions.created_at`. `buildStandings()` calcule les points en
  sommant les game-logs dans la fenêtre `added_at → removed_at` ; si cette fenêtre ne reflète
  pas la vraie date du mouvement, les points sont mal attribués.
- Une date forcée sans heure vaut `T12:00:00Z` (8 h, heure de l'Est) : elle prend effet **avant**
  tous les matchs de cette date — **sauf** si un joueur du lot a déjà bougé plus tard ce jour-là chez
  ce pooler : le lot est alors placé 1 s après ce mouvement (David, 2026-12-19 — cas Rakell : ballotage
  à 16 h 09 puis activation en après-midi, que 8 h plaçait avant l'ajout). L'admin peut aussi saisir
  une **heure** (heure de l'Est), dans Gestion d'effectifs (`forcedTime`) et dans Corrections.
  Jamais deux lots d'un pooler au même instant (ordre indéterminé au classement, lots fusionnés dans
  Corrections) : décalé d'une seconde (`avoidSameInstant`). Logique partagée : `lib/forcedEffectiveTime.ts`. Dans Gestion d'effectifs, l'admin est averti si un match d'un joueur du panier est déjà
  commencé à cette date (`startedTeamsOnDate()`, `lib/gameDayLock.ts`) : le changement est alors
  rétroactif pour ce match, sans blocage.
- **Match « commencé » = vraie mise au jeu** (David, 2026-11-09) : `gameState` de l'horaire LNH
  (`LIVE`/`CRIT`/`FINAL`/`OFF`), pas l'heure prévue — toujours `isGameStarted()`
  (`lib/gameDayLock.ts`). Un changement accepté après l'heure prévue mais avant la mise au jeu est
  daté juste avant l'heure prévue, car `buildStandings()` compare à `game_start_time` (heure prévue).
- Avant de "corriger" ou d'ajouter une saisie de date historique quelque part : vérifier
  d'abord si un mécanisme de surcharge existe déjà (chercher `forcedDate`, `transactionDate`,
  `changedAt`, `txTs`) avant de supposer qu'il faut le construire.
- Bug corrigé le 2026-06-20 dans `/admin/transactions` (`submitTransactionAction`) : la date
  historique n'était appliquée qu'à `transactions.created_at`, pas aux mutations réelles sur
  `pooler_rosters`. Voir `SUIVI_PROJET.md` (session 2026-06-20).

**Mécanique de `buildStandings()` (`app/lib/standings.ts`) :**
- Fenêtre de base par ligne `pooler_rosters` : `added_at → removed_at` (`null` = toujours actif).
  Aucun match hors de cette fenêtre n'est considéré, peu importe `roster_change_log`.
- **Joueur libéré sans avoir jamais eu de `added_at` réel** (David, 2026-09-08) — Mode init
  crée les lignes avec `added_at=null` ; il ne devient réel qu'au clic sur "Démarrer la
  saison" (`demarrerSaisonAction`). Un joueur libéré en pré-saison avant ce moment (ex: via le
  libre-service de `/repechage-agents-libres`) n'a donc jamais eu de fenêtre valide —
  `buildStandings()` l'exclut complètement de la liste retournée (`stillRostered=false` et
  `added_at===null` sur sa dernière ligne) plutôt que de l'afficher "PARTI" avec 0 partout.
  Distinct d'un joueur relâché après un vrai début de saison (`added_at` non nul) : celui-là
  garde sa trace normalement, même si `periods` est vide pour une autre raison (ex: jamais
  activé, resté réserviste tout du long).
- À l'intérieur de la fenêtre, `statusAt()` détermine le statut réel du joueur à l'heure de
  chaque match à partir de `roster_change_log` (événements avec `new_type` non nul, triés par
  `changed_at` — la date **effective**, pas la date de saisie). Seuls les matchs où le statut
  résolu est `'actif'` comptent des points.
- **Avant le tout premier événement connu** pour ce `(pooler, joueur)` : le statut retenu est
  `old_type` de cet événement (pas le `player_type` courant de la ligne). Piège : un ajout en
  direct (`addPlayerAction`, hors Historique) journalise un événement à l'horodatage réel de
  l'action ; si une correction Historique ultérieure (ex: Changement de type) porte une date
  effective **antérieure**, elle devient le nouvel événement le plus ancien chronologiquement
  — mais le tout premier événement "réel" (l'ajout) reste dans la liste avec une date plus
  tardive. Bug corrigé le 2026-07-17 (`statusAt` retombait sur le type courant au lieu de
  `old_type` pour cette fenêtre) — voir `SUIVI_PROJET.md`.
- **Changement de type et `added_at`** : quand une date effective précède `added_at` de la
  ligne visée, `added_at` est automatiquement reculé à cette date (avec avertissement non
  bloquant) — la date effective saisie fait toujours foi comme date de début pour le joueur
  concerné. Logique partagée dans `computeTypeChangeAddedAt()` (`app/lib/rosterTypeChange.ts`),
  utilisée par les interfaces qui modifient `player_type` sur une ligne existante sans
  jamais toucher `added_at` : `/admin/historique` (Changement de type, et depuis le
  2026-07-25 la branche Échange même pooler quand le joueur retiré change de statut au lieu
  de quitter le pool — les deux passent par la même fonction interne `applyTypeChange`),
  `/gestion-effectifs` (`activate`/`deactivate`, checkbox admin "Forcer une date effective"),
  `/admin/transactions` (`type_change`/`promote`/`reactivate`, `transactionDate`). Toute
  nouvelle action qui modifie `player_type` sur une ligne existante avec une date
  potentiellement passée doit passer par cette même fonction plutôt que de dupliquer la logique.
  Paramètre optionnel `minEffectiveTs` (David, 2026-09-21) — plancher, typiquement
  `saison_start_date` : évite de reculer `added_at` jusqu'à aujourd'hui quand une
  activation/désactivation a lieu après "Démarrer la saison" mais avant la vraie date de
  début (ex: saison démarrée le 21 pour un vrai début le 29 — aucun match joué entre les deux,
  reculer n'apporte rien et n'affiche qu'un avertissement trompeur). Branché dans
  `/gestion-effectifs` et `/admin/transactions` ; **pas** dans `/admin/historique`, qui saisit
  délibérément des dates passées et doit garder le comportement d'origine sans plancher.
  Même plancher appliqué directement (sans passer par `computeTypeChangeAddedAt`, pas de ligne
  existante à consulter pour un nouvel ajout) dans `addNewPlayer` (`gestion-effectifs/
  actions.ts`, David 2026-09-21) — une signature (agent libre, ballotage) faite après
  "Démarrer la saison" mais avant la vraie date de début affichait sinon une date de début
  trompeuse dans le popup de périodes, repéré en testant le ballotage dans une fenêtre où
  `season_started=true` mais `saison_start_date` pas encore atteinte.
- **Périodes affichées** (`PlayerContrib.periods`, popup ↩ dans `/classement` et
  `/poolers/[id]`) : une entrée par fenêtre **active** contiguë (via `activeSegments()`), pas
  une entrée par ligne `pooler_rosters`. Un joueur réactivé plusieurs fois sans jamais quitter
  le pool (recrue/réserve↔actif sur la même ligne continue) affiche donc une période par
  fenêtre active, pas une seule période couvrant toute la ligne.
- **Piège — ligne `roster_change_log` non-historique plus récente qu'une correction
  Historique** : il existe en base des lignes `roster_change_log` sans préfixe `hist_`
  (`activation`/`ajout_recrue`/`retrait`/`ajout_reserviste`/`deactivation`,
  `is_admin_override=false`) qui ne viennent pas de `/admin/historique` — un instantané de
  l'état courant à un moment donné. Si on saisit ensuite une correction `/admin/historique`
  avec une date effective **antérieure** à une telle ligne existante pour le même joueur,
  `statusAt()` (trie uniquement par date effective, pas par date de saisie) applique cette
  vieille ligne *après* la correction et fait réapparaître le statut d'avant-correction à
  partir de sa date — un faux "Période 2" dans le popup. `submitHistChangeAction` ne
  détecte ni ne nettoie ces lignes en conflit. Repéré et corrigé manuellement en staging le
  2026-07-20 (21 lignes supprimées sur 365 candidates, voir `SUIVI_PROJET.md`).
  **Garde-fou ajouté** le même jour : `checkFutureRosterConflict()`
  (`app/lib/rosterTypeChange.ts`) bloque (au lieu de nettoyer automatiquement — impossible
  de distinguer un artefact obsolète d'un vrai événement futur réel sans risquer d'effacer
  une donnée réelle) toute saisie qui créerait ce conflit. Câblé dans `submitHistChangeAction`
  (`/admin/historique`, type_change, et depuis le 2026-07-25 la branche Échange même pooler
  quand le joueur retiré change de statut plutôt que de quitter le pool — voir plus haut),
  `deactivate`/`activate`/`addNewPlayer` (`/gestion-effectifs`), et `submitTransactionAction`
  (`/admin/transactions` — `transfer` arrivée, `promote`/`reactivate`/`type_change`, `sign`).
  Toujours pas câblé dans les chemins `trade`/`ajout`/`retrait` de `/admin/historique`, ni
  dans le retrait complet (sortie du pool) d'Échange même pooler — scope volontairement
  limité, risque de collatéral jugé plus élevé pour un gain plus faible.
- **Gap distinct comblé le 2026-07-20** : `/admin/transactions` (`submitTransactionAction`)
  mettait à jour `pooler_rosters.player_type` mais n'écrivait **aucune** ligne
  `roster_change_log` — `statusAt()` ne voyait donc jamais ces transitions et retombait sur
  le type courant pour toute la fenêtre, avec un vrai risque de fausser des points de la
  saison en cours (contrairement au bug des périodes fantômes, sans impact réel car daté
  après la fin de saison). Toutes les branches (`transfer`/`ballotage`/`promote`/
  `reactivate`/`sign`/`release`/`type_change`) journalisent désormais dans
  `roster_change_log`, avec le même vocabulaire `change_type` que `/gestion-effectifs` et
  `/admin/rosters` (`activation`/`deactivation`/`ajout_reserviste`/`ajout_recrue`/`retrait`/
  `ltir`/`retour_ltir`/`changement_type`).

**Classement hebdomadaire/mensuel (`app/lib/dateRanges.ts`) — David, 2026-09-17 :**
- `buildStandings(supabase, seasonId, range?)` accepte maintenant un 3ᵉ paramètre optionnel
  `{ from, to }` (ISO, `from` inclusif/`to` exclusif) — filtre la requête `player_game_logs`
  (au niveau DB, en plus du filtre `season`/`game_type` existant) sans toucher au reste du
  calcul : le statut réel du joueur à chaque match (`statusAt()`/`activeSegments()`) continue
  de se baser sur tout l'historique de la saison, seule la somme des points est bornée à la
  fenêtre demandée. `/classement` (sans `range`) est inchangée, rétrocompatible.
- Semaine = **lundi à dimanche**, heure de l'Est (choix de David — convention la plus
  courante) ; mois = mois civil. `mondayOfWeek()`/`weekRange()`/`monthRange()`
  (`app/lib/dateRanges.ts`) gèrent la bascule heure d'été/hiver via une conversion
  minuit-heure-de-l'Est → UTC dynamique (`localMidnightUTC()`, basée sur `Intl.DateTimeFormat`
  plutôt qu'un décalage fixe -04:00/-05:00) — nécessaire ici (contrairement au `T12:00:00Z`
  utilisé ailleurs dans le projet pour des dates sans heure précise) parce qu'on compare
  contre de vraies heures de match proches de minuit.
- Routes `/classement/hebdomadaire?semaine=YYYY-MM-DD` (n'importe quelle date de la semaine —
  normalisée au lundi) et `/classement/mensuel?mois=YYYY-MM`, chacune avec navigation
  précédent/suivant (`WeekNav.tsx`/`MonthNav.tsx`, même patron que `ResultatsManager.tsx` —
  bouton "suivant" caché quand on est déjà sur la période courante, pas de borne sur "précédent").
  Les deux réutilisent tel quel `ClassementTable` (`app/app/classement/ClassementTable.tsx`,
  qui ne prend que `standings` en prop) — aucune duplication d'affichage, seule la fenêtre de
  calcul change.
- Le détail par période (popup ↩) affiche les dates de la fenêtre d'activation réelle du
  joueur (`added_at`/`removed_at` de la ligne `pooler_rosters`), pas la semaine/le mois
  affiché — cosmétique mineur assumé (le total de points, lui, est bien borné à la période).

**Saisons de contrats sur `/joueurs` (David, 2026-09-08)** — `JoueursTable.tsx` calcule
dynamiquement ses 5 colonnes de saisons à partir de `pool_seasons.season` (saison active,
passée en prop par `page.tsx`) via `buildSeasons()`, plutôt qu'une liste codée en dur — un
ancien `CURRENT_SEASON = '2025-26'` figé se désynchronisait à chaque transition de saison.
Si une page affiche une saison NHL en dur ailleurs, vérifier qu'elle dérive bien de
`pool_seasons.is_active` avant de la reproduire.

**Protection recrue (`app/lib/rookieProtection.ts`) — David, 2026-09-07, règle des 5 ans
revue le 2026-09-14 :**
- `isRookieProtectionExpired(rookieType, poolDraftYear, isElcActive, seasonStartYear)` : pour
  `repeche`, `(seasonStartYear - poolDraftYear) >= 5` **seulement** — la fin de l'ELC ne compte
  plus, contrairement à la version du 2026-09-07 (`!isElcActive || ...`). Trouvé en pratique
  (David, 2026-09-14) : Leo Carlsson et Connor Bedard, repêchés par le pool en 2023, ELC
  terminé et gros nouveau contrat (18M$/15M$) compté au complet contre le cap de leur pooler
  dès la transition de saison, alors qu'ils étaient encore dans leur fenêtre de 5 ans — le
  pooler doit garder l'option de les laisser en banque le temps de décider, sans se sentir
  obligé de payer le plein salaire tout de suite juste parce que l'ELC est fini. Pour
  `agent_libre`, `!isElcActive` seul (inchangé — pas de fenêtre de 5 ans pour un agent libre,
  repêché par le pool seulement).
- checkSeasonConformity, BanqueRecruesManager.tsx et poolers/[id]/page.tsx ont leur propre
  copie divergente de cette règle (pré-existant, hors scope d'unifier) mais implémentaient déjà
  les 5 ans purs pour un repêché — seule cette fonction centrale avait encore le vieux
  comportement, d'où l'incohérence trouvée par David.
- Quand la protection expire, la perte du statut recrue (`rookie_type`/`pool_draft_year`
  effacés) est **automatique et permanente**, sans étape de décision séparée — remplace le
  passage par la banque de recrues + activation manuelle du 2026-09-03 (jugé trop de
  friction : le pooler gère son surplus de salaire lui-même, de A à Z, via le libre-service
  actif↔réserviste/libération déjà en place sur `/repechage-agents-libres`, plutôt que
  d'attendre une action de l'admin). Deux cas selon où se trouve le joueur au moment de
  l'expiration :
  - déjà `actif`/`reserviste` : reste exactement où il est (aucun changement de
    `player_type`, donc pas de transaction ni de `roster_change_log` — simple retrait du tag
    de protection devenu caduc).
  - encore en banque (`player_type='recrue'`, jamais promue) : promotion automatique en
    `actif`, via le même chemin que l'ancien bouton "Activer" manuel
    (`applyTransactionItems`, `action_type='promote'` — hérite gratuitement de sa logique :
    `added_at`, `checkFutureRosterConflict`, effacement des champs recrue), mais avec le
    client admin (`createAdminClient()`) puisque ce cas tourne aussi depuis
    `/repechage-agents-libres` (page pooler, pas admin), où le client de la requête n'a pas
    accès en écriture à `transactions`/`transaction_items` (RLS admin-only).
  Deux points d'entrée : `transitionSeasonAction` (`admin/config/actions.ts`, une fois par an
  à la transition de saison — ne gère que le premier cas ci-dessus, en clair dans la copie de
  roster ; depuis le 2026-09-28, y renvoie aussi en banque (`player_type='recrue'`) tout
  actif/réserviste dont la protection est encore valide, ainsi que tout actif/réserviste jamais
  classé recrue mais avec un vrai contrat ELC pour la saison cible (classé `'agent_libre'`) —
  `'promote'` préserve ensuite
  `rookie_type` tant qu'elle n'est pas expirée, donc la réactivation par le pooler reste
  réversible) et `syncExpiredRookieProtection()` (interne, `admin/presaison/actions.ts`, gère les
  deux cas), appelée en tout début de `loadPresaisonDataAction` — se réapplique à **chaque
  chargement** de `/admin/init?tab=presaison` ou `/repechage-agents-libres`, pour capter les
  cas qui échapperaient à la transition annuelle (ex: un agent libre recrue dont l'ELC se
  termine en cours de pré-saison, ou une recrue de banque jamais promue).
- L'admin garde "Promouvoir recrue" (`/admin/transactions`, `action_type='promote'`) et le
  panneau "Activation obligatoire" de `/admin/init?tab=recrues` (`BanqueRecruesManager.tsx`,
  boutons Activer/Libérer) comme filet de sécurité manuel — rarement déclenché maintenant,
  puisque l'activation auto le devance dans l'immense majorité des cas (seule une erreur
  silencieuse de `syncExpiredRookieProtection`, journalisée en console, y laisserait
  vraiment une recrue expirée).
- Le pooler peut aussi activer ou libérer **n'importe quelle** recrue de sa propre banque à
  tout moment (pas seulement celles à protection expirée) depuis `/repechage-agents-libres`
  ("Activer ou libérer une recrue", `submitSelfServiceAction`, `action_type='promote'` ou
  `'release'`) — tracé comme une vraie transaction, comme le reste du libre-service.
- **Remettre en banque un joueur actif/réserviste encore protégé** (David, 2026-09-09) :
  `submitSelfServiceAction`, `action_type='type_change'` avec `new_player_type='recrue'` —
  même geste que le libre-service admin (`PoolerCard`/`AgentsLibresDashboard.tsx`, marqueur ★
  "banqueEligible"), mais initié par le pooler lui-même. Éligibilité revérifiée côté serveur :
  `rookie_type` doit être non-null sur la ligne actuelle — donc dépend entièrement de
  `isRookieProtectionExpired` ci-dessus pour rester disponible aussi longtemps que la
  protection n'est pas vraiment expirée (c'est le bug trouvé par David le 2026-09-14 : la
  vieille règle effaçait `rookie_type` dès la fin de l'ELC, faisant disparaître le bouton ★
  avant les 5 ans). Comme tout le libre-service pré-saison, disparaît dès que
  `season_started=true` — un joueur qui a déjà commencé la saison comme actif ne peut plus
  être renvoyé en banque par ce chemin (choix délibéré, David).
- **Qui pose quel type (David, 2026-10-07)** : seul le repêchage des recrues du pool pose
  `repeche` ; tout autre ajout (signature, Mode init, Banque de recrues) est `agent_libre` par
  défaut — ne jamais le déduire du repêchage LNH (`players.draft_year`). Correction manuelle sur
  `/admin/init?tab=recrues` (✎, aussi pour les actifs/réservistes encore protégés), permise même
  saison démarrée (`updateRookieTypeAction`).
- L'ancien panneau "Décisions requises — Recrues hors ELC" (résolution manuelle
  garder-actif/remettre-en-banque, `resolveElcDecisionAction`) reste retiré (2026-09-03).

**Cap simulé pour joueur sans contrat (`app/lib/capUtils.ts`) :**
- **RFA seulement (David, 2026-10-01)** : l'estimé ne s'applique qu'à un joueur dont la ligne
  `player_contracts` de la saison a `contract_status='RFA'` ; un UFA sans contrat compte 0 $.
  `getEffectiveCap()` retourne aussi `unsignedStatus` (badge `UnsignedBadge` : « RFA (estimé) » /
  « UFA (sans contrat) »). Toute requête qui alimente la fonction doit ramener
  `season, cap_number, contract_status`.
  Le suivi de conformité (`cap_signing_watch`, « Vérifier les signatures ») couvre les deux :
  RFA estimé et UFA sans contrat à 0 $.
- `getEffectiveCap(contracts, season, unsignedMultiplier)` : sans contrat réel pour la
  saison, simule un cap = contrat de la saison précédente × `app_settings.
  unsigned_player_cap_multiplier` (défaut 1.20) — évite qu'un joueur non signé compte 0$
  (avantage caché). Branché dans `/admin/presaison`, `/gestion-effectifs`, `/poolers/[id]`
  (badge "≈ estimé"), et depuis le 2026-08-31 aussi dans `submitRosterAction`
  (`admin/rosters/actions.ts`) et `submitTransactionAction` (`admin/transactions/actions.ts`,
  via `app/lib/rosterLimits.ts` — voir plus bas) — pas encore dans `poolers/page.tsx` (liste).
- Suivi de conformité continue : `/admin/effectifs?tab=conformite` — bouton "Vérifier les
  signatures" (vérification manuelle, pas de lien automatique avec le pipeline Python)
  détecte quand un joueur surveillé obtient un vrai contrat, notifie le pooler par push
  s'il dépasse alors le plafond (`app_settings.cap_deadline_days`, défaut 7 jours) via la
  table `cap_signing_watch`. Le pooler peut réagir comme il veut (libérer, échanger,
  ajuster) ; passé le délai, seul l'admin peut libérer le joueur manuellement — jamais
  automatique.

**Dates limites des poolers (`app/lib/deadlineSync.ts`) — David, 2026-10-16 :** ballotage,
échanges et plafond sont réglés aussi depuis l'accueil (`after()`, une fois par heure, `lib/homeSyncs.ts`), plus
seulement à l'ouverture de leur onglet. Un rappel push + courriel par délai, une seule fois
(colonnes `*_reminder_sent_at`) : ballotage le dernier jour aux poolers sans réponse, ballotage
remporté 24 h avant la fin, échange 1 jour avant, plafond 2 jours avant ; avis aux admins quand
un ballotage devient bloqué. Toute mise à jour de règlement est conditionnelle au statut attendu.
Réponses au ballotage visibles par l'admin seulement, et **jamais avant la fin du délai** (David,
2026-10-26 — l'admin est aussi pooler, par équité) : historique de l'onglet Ballotage et résumé
push à l'attribution (« attribué à W, réclamé par A, B »). Aucun avis par réclamation.

**Ballotage en cours de saison (`app/lib/waiverClaims.ts`) — David, 2026-09-15 :**
- Déclencheur : un pooler libère un joueur (`/gestion-effectifs`, action "Libération"), l'admin
  libère un joueur en son nom (`/admin/transactions`, `action_type='release'`), ou un pooler
  libère un joueur comme ajustement à la confirmation d'un échange (`executeTradeOffer()`,
  `lib/tradeOffers.ts` — oublié jusqu'au 2026-11-12, cas Andersson) — **toute nouvelle voie de
  libération doit appeler `createWaiverClaimForRelease`** ; dans tous les cas **seulement si
  `pool_seasons.season_started=true`** (`createWaiverClaimForRelease`
  revérifie lui-même ce flag, sans dépendre de l'appelant). Les libérations en rafale de la
  pré-saison (`/repechage-agents-libres`) ne déclenchent jamais de ballotage — hors scope
  (elles tournent de toute façon toujours avant que `season_started` bascule à `true`).
- Priorité : `priority_snapshot` (JSONB, ordre = priorité décroissante) **snapshotté** au
  moment de la libération, pire classé en premier. Ni recalculé, ni mis à jour si le classement
  change avant la résolution. Deux sources selon la date (`computeWaiverPriority`,
  `app/lib/waiverClaims.ts`, David 2026-09-21) : **avant le 1er novembre** de l'année de début
  de saison, utilise `pool_seasons.presaison_draft_order` tel quel (même ordre — pire en
  premier — déjà utilisé pour le repêchage des recrues/agents libres, déjà ajustable
  manuellement via `DraftOrderEditor.tsx`) plutôt que le classement réel, qui n'a pas encore de
  sens en tout début de saison (`buildStandings()` retournerait un tableau vide tant qu'aucun
  match n'est joué). **À partir du 1er novembre**, classement réel de la saison en cours
  (`buildStandings()` inversé) comme avant ; si ce classement est encore vide à ce moment-là
  (cas limite), repli sur `presaison_draft_order` plutôt que de bloquer le ballotage. Bascule à
  minuit heure de l'Est le 1er novembre (`localMidnightUTC`, 2026-10-30). Égalité de points
  (David, 2026-10-30) : plus faible moyenne de points par match (matchs joués comme actif) devant,
  puis l'ordre pré-saison — jamais l'ordre alphabétique (`orderWorstFirst()`).
- **Fenêtre par jour civil, pas par délai roulant (David, 2026-09-21)** — `app_settings.
  waiver_claim_days` (défaut 2, éditable dans Configuration → Général de `/admin/pool?tab=config`
  depuis le 2026-10-19, `WaiverSettingsForm.tsx` + `lib/waiverSettings.ts` ; `/aide` affiche la
  valeur en vigueur, `WaiverDeadlineText.tsx`) : un joueur libéré un
  jour J reste réclamable jusqu'à **23h59 heure de l'Est du jour J+N**, peu importe l'heure
  exacte de la libération (ex: libéré lundi, `waiver_claim_days=2` → réclamable jusqu'à
  mercredi 23h59, attribué le jeudi) — remplace l'ancien délai roulant en heures
  (`waiver_claim_hours`, ex-défaut 72h), dont l'heure limite exacte dépendait de l'heure de la
  libération et prêtait à confusion. `computeWaiverWindow()` (`app/lib/waiverClaims.ts`)
  calcule `expiresAt` = minuit ET du jour **suivant** le dernier jour réclamable (le moment
  exact où `resolveExpiredWaiverClaims()` peut résoudre le claim) ; l'affichage humain
  (notification, `formatExpiry()` dans `BallotageTab.tsx`) recule d'une minute pour montrer
  "23h59" plutôt que "00h00 le lendemain". Snapshotté dans `waiver_claims.window_days` à la
  création (`window_hours`/`waiver_claim_hours` conservés en base pour compat historique, plus
  lus par le code).
- Réclamation : `/gestion-effectifs` → onglet **Ballotage**, ouvert à tous les poolers
  (`submitWaiverClaimAction`, `gestion-effectifs/waiver-actions.ts`) — sauf le pooler qui vient
  de libérer le joueur. Plusieurs réclamations possibles sur la même claim ; seule la priorité
  tranche à la résolution.
- Résolution : **paresseuse**, au chargement de l'onglet Ballotage (`getWaiverClaimsAction`
  appelle `resolveExpiredWaiverClaims()` puis `resolveExpiredAwardedClaims()` — même patron que
  `syncExpiredRookieProtection`, `admin/presaison/actions.ts` — pas de tâche planifiée). Pour
  chaque claim `open` dont `expires_at` est passé : aucune réclamation → `resolved_unclaimed`
  (le joueur reste un agent libre normal) ; sinon le gagnant (premier `pooler_id` de
  `priority_snapshot` parmi les requérants) passe le claim à **`status='awarded'`**
  (`awarded_to_pooler_id`, `awarded_at`) et est notifié par push/courriel.
- **Complétion par le gagnant, pas d'ajout automatique (David, 2026-09-21)** — avant cette date,
  la résolution ajoutait directement le joueur en réserviste au gagnant, ce qui pouvait dépasser
  son cap et finir `status='blocked'`, obligeant l'admin à intervenir à chaque fois. Le gagnant
  complète maintenant lui-même sa transaction depuis `/gestion-effectifs` (onglet Mouvements) :
  tant qu'il a un claim `awarded`, un bandeau ambre y affiche le joueur avec deux boutons
  "Ajouter (Réserviste)"/"Ajouter (Actif)" (`getAwardedWaiverClaimsAction`,
  `handleAddAwardedClaim`, `GestionEffectifsManager.tsx`) qui poussent directement une action
  `type='ballotage'` dans le panier, sans passer par la recherche manuelle — le joueur et le
  `waiverClaimId` viennent du claim, pas d'un choix libre. Le pooler ajoute au besoin une
  libération dans le même lot : `submitBatchAction` revalide tout le panier avec
  `validateRosterLimits` comme n'importe quel autre lot, ce qui force la conformité sans jamais
  bloquer l'admin. Revalidation serveur dans `addNewPlayer` (`gestion-effectifs/actions.ts`) :
  un `type='ballotage'` non-admin exige un `waiverClaimId` pointant vers un claim `awarded` à ce
  pooler pour ce joueur exact, sinon rejeté — empêche d'ajouter n'importe quel joueur sous cette
  étiquette. Une fois l'ajout réussi, le claim passe `resolved_claimed`.
- **Renoncer à un ballotage remporté** (David, 2026-10-30 — demande d'un pooler) : bouton
  « Renoncer » du bandeau de Mouvements, permis au gagnant pendant son délai seulement (ensuite
  `blocked`, l'admin décide). `renounceAwardedWaiverClaim()` : sa réclamation passe `refused`, le
  claim va au réclamant suivant de `priority_snapshot` (nouvel `awarded_at`, nouveau délai, rappel remis à
  zéro, notifié) ou passe `resolved_unclaimed`. Mise à jour conditionnelle (double clic), avis aux admins.
- **Garde-fou contre la signature directe d'un joueur au ballotage (David, 2026-09-21)** — un
  joueur avec un claim `open` ou `awarded` est exclu de la recherche libre-service normale
  (`searchPlayersAction`) et, en profondeur, bloqué dans `addNewPlayer` pour tout signingType
  autre que `'ballotage'` (`isPlayerUnderActiveWaiverClaim()`, `app/lib/waiverClaims.ts`) —
  seul le bandeau ci-dessus peut l'ajouter, tant que la réclamation n'est pas résolue/expirée.
  Ne s'applique pas à l'admin (`/admin/transactions` reste le filet de sécurité, y compris pour
  compléter manuellement un claim `blocked` après le délai ci-dessous).
- **Délai pour compléter : 23 h 59 ET le 2e jour après l'attribution** (David, 2026-12-27 — ex-délai
  roulant de 48 h, heure exacte trop confuse ; `waiverCompletionExpiresAt()`, `lib/waiverDeadline.ts`,
  affichage `formatEndOfDayDeadline()`, `lib/deadlineFormat.ts` : bandeau (rouge sous 12 h), « À faire »,
  avis, rappel du dernier jour, historique) — si le gagnant n'a rien fait à la fin du délai, `resolveExpiredAwardedClaims()` passe le
  claim à `status='blocked'` (`error_message` rempli) : l'admin traite alors manuellement via
  `/admin/transactions`, même philosophie que la protection recrue/`cap_signing_watch`
  ci-dessus. Une signature (`sign`) du joueur au gagnant dans `/admin/transactions` ferme le claim
  (`completeWaiverClaimBySigning`, 2026-12-04). Un claim `awarded` reste visible dans l'historique de l'onglet Ballotage
  (`STATUS_LABEL`/`STATUS_COLOR`, `BallotageTab.tsx`) pendant qu'il attend.
- **Comptes de réclamations/refus jamais exposés aux poolers tant qu'un claim est ouvert
  (David, 2026-09-21)** — `getWaiverClaimsAction` ne renvoie plus `claimCount`/`refusedCount`
  (supprimés de `WaiverClaimView`) et sa requête sur `waiver_claim_requests` est filtrée
  `.eq('pooler_id', user.id)` — un pooler ne voit jamais même via le réseau qui d'autre a
  réclamé/refusé, seulement son propre statut. Repéré par David : ces comptes révélaient de
  l'info stratégique (qui est intéressé) avant que la priorité tranche. Une fois résolu, seul
  le nom du gagnant apparaît dans "Activité récente" (jamais les comptes), inchangé.
- **Lien cliquable dans les courriels/push (David, 2026-09-21)** — même patron que babillard/
  planification (`process.env.NEXT_PUBLIC_SITE_URL` + `<a href>`, "Voir sur Cap Crunch") : la
  notification de libération et le "garanti" pointent vers `/gestion-effectifs?tab=ballotage`
  (`GestionEffectifsManager.tsx` accepte `initialTab`, lu depuis `?tab=` par `page.tsx`) ; la
  notification "tu as remporté" pointe vers `/gestion-effectifs` (onglet Mouvements par défaut,
  où se trouve le bandeau à compléter).
- **Analyser dans le simulateur avant de réclamer (David, 2026-09-21)** — bouton "Analyser" sur
  chaque claim ouvert de `BallotageTab.tsx`, lien vers `/simulation?addPlayer=<playerId>` :
  pré-remplit l'onglet "Mon alignement" avec ce joueur en simulation
  (`loadPlayerByIdAction`, `app/simulation/actions.ts`, `preloadPlayerId` sur
  `SimulationTool.tsx`) pour évaluer l'impact avant de s'engager, sans rien soumettre. Pure
  lecture, aucun lien avec la réclamation elle-même.
- Écriture directe (pas de réutilisation d'`applyTransactionItems`, `admin/transactions/
  actions.ts`) : `waiverClaims.ts` importe `applyTransactionItems` nulle part — un import dans
  l'autre sens (`admin/transactions/actions.ts` appelle `createWaiverClaimForRelease` pour
  brancher sur son propre `action_type='release'`) aurait créé un cycle. La résolution
  duplique donc le strict minimum de la logique 'sign' d'`applyTransactionItems` plutôt que de
  la réutiliser.
- RLS `waiver_claims`/`waiver_claim_requests` : lecture publique + admin seulement en écriture
  (même patron que `presaison_draft_state`/`presaison_pooler_ready`) — toutes les écritures
  (création de claim, réclamation, résolution) passent par `createAdminClient()` depuis des
  Server Actions qui font leur propre vérification d'autorisation.
- **Refuser + notification anticipée "garanti" (David, 2026-09-21)** — `waiver_claim_requests`
  a maintenant une colonne `status` (`'claimed'` | `'refused'`, une seule ligne par
  `(waiver_claim_id, pooler_id)` grâce à la contrainte `UNIQUE` déjà en place) plutôt qu'une
  nouvelle table : refuser (`refuseWaiverClaimAction`) est toujours permis, y compris après
  avoir réclamé (changer d'avis) ; l'inverse (refusé → réclamé) est bloqué de façon permanente,
  pour ne jamais invalider une garantie déjà notifiée à quelqu'un de moins prioritaire.
  Après une réclamation, le bouton s'appelle « Retirer ma réclamation », avec une confirmation
  qui rappelle que c'est définitif (David, 2026-10-30 — « Refuser » portait à confusion).
  `resolveExpiredWaiverClaims` ne considère que `status='claimed'` comme de vraies
  réclamations. `checkGuaranteedWaiverWinner()` (`app/lib/waiverClaims.ts`), appelée après
  chaque réclamation ET chaque refus (pas de tâche planifiée, déclenchée par l'action
  elle-même) : trouve le réclamant le plus prioritaire actuel (`leaderId`, premier de
  `priority_snapshot` présent dans les `status='claimed'`) et vérifie que **tous** les poolers
  plus prioritaires que lui ont un refus explicite enregistré (un silence ne compte jamais
  comme un refus — un pooler qui n'a pas encore répondu pourrait encore réclamer). Si c'est le
  cas, notifie ce réclamant par push/courriel qu'il est garanti de l'obtenir, et marque
  `guaranteed_notified_at` (colonne sur `waiver_claim_requests`) pour ne jamais le notifier deux
  fois pour le même claim. Le pooler le plus prioritaire de toute la liste est déjà "garanti"
  dès sa propre réclamation (aucun refus requis, la liste des poolers plus prioritaires que lui
  est vide) — géré par le même appel après une réclamation, pas seulement après un refus.

**Règles d'alignement consolidées (`app/lib/rosterLimits.ts`) — David, 2026-08-31, exactitude
corrigée le 2026-09-20 :**
- `validateRosterLimits(entries, poolCap)` : **exactement** 12 attaquants / 6 défenseurs /
  2 gardiens actifs (un dépassement ET un sous-effectif sont tous les deux bloquants — corrigé
  le 2026-09-20 : la version d'origine ne bloquait qu'un dépassement, ce qui permettait à tort
  un mouvement d'effectif de laisser un pooler en sous-effectif ; en cours de saison,
  l'alignement doit toujours respecter les minimums après un mouvement soumis — c'est
  justement pour ça que les mouvements groupés existent, pour permettre de libérer et
  d'activer en un seul geste sans jamais passer par un état invalide), minimum 2 réservistes
  (pas de maximum — un pooler peut en garder plus que 2), masse salariale ≤ cap du pool.
  Fonction pure, `capNumber` toujours pré-résolu par l'appelant via `getEffectiveCap()` (jamais
  un `cap_number` brut — corrige un bug où `submitTransactionAction` comptait un joueur non
  signé comme 0$).
- Utilisée par `submitTransactionAction` (admin/transactions), `submitRosterAction`
  (admin/rosters, Mode init désactivé) et `submitBatchAction` (`gestion-effectifs/actions.ts`
  — self-service pooler, qui n'avait *aucune* validation de ce genre avant cette date).
  `submitBatchAction` simule l'état final du roster **avant** d'écrire quoi que ce soit
  (le lot s'applique action par action en écriture directe, contrairement à `submitRosterAction`
  qui construit déjà un état virtuel) — voir le bloc "Validation de l'état final" en tête de
  la fonction. Sautée entièrement quand l'appelant est admin (override délibéré), et de toute
  façon inatteignable pour un pooler avant que `season_started=true` (voir ci-dessus).
- `app/lib/seasonConformity.ts` (`checkSeasonConformity`) reste un validateur **distinct** —
  même règle de comptage par position depuis le 2026-09-20 (les deux exigent 12/6/2 exact), mais
  ajoute la déclaration "prêt" par pooler par-dessus, et reste utilisé uniquement comme
  condition de blocage de "Démarrer la saison", pas à chaque transaction.
- Signer un agent libre pendant la pré-saison (repêchage AL, `submitTransactionAction`) a sa
  propre validation distincte (David, 2026-09-20) — `validateRosterLimits` est sautée en
  pré-saison (`skipEnforcement`, voir plus bas), donc une signature ne peut pas être bloquée
  par elle ; un garde-fou séparé vérifie plutôt qu'il resterait assez d'espace cap pour combler
  les postes encore manquants au salaire minimum LNH après la signature — sinon la saison ne
  pourrait jamais démarrer sans qu'on l'ait vu venir pendant le repêchage. Bug trouvé en
  pratique : une signature à 5M$ acceptée alors qu'il ne restait plus assez d'espace pour le
  dernier réserviste requis.
- Contextes "override" intentionnels, sans validation ni journal, vérifiés et laissés tels
  quels : Mode init/Banque de recrues (`admin/rosters/actions.ts`, voir plus haut — bloqués
  depuis le 2026-08-31 dès que `season_started=true`, garde-fou séparé), `presaison/actions.ts`
  (ELC, retour LTIR), `submitTransactionAction` tant que `season_started=false`,
  `/admin/historique` (reconstruction d'un historique passé, règles potentiellement différentes
  à l'époque).

**Statistiques AHL (`app/lib/ahl-stats.ts`) — David, 2026-09-17 :**
- Source : API HockeyTech/LeagueStat (`https://lscluster.hockeytech.com/feed/index.php`,
  `client_code=ahl`), même fournisseur que theahl.com — pas d'équivalent à l'API LNH publique
  (`api.nhle.com`) déjà utilisée par `/statistiques`. Clé (`key=...`) trouvée dans l'onglet
  Réseau du navigateur sur theahl.com/stats — publique de fait (visible par n'importe quel
  visiteur du site, pas une clé secrète), mais propre à ce client (le même mécanisme existe
  pour la PWHL avec une clé différente, `client_code=pwhl`). Si la clé change côté HockeyTech,
  la retrouver de la même façon (F5 sur theahl.com/stats, onglet Réseau, filtrer `hockeytech`).
- Réponses JSON enveloppées dans des parenthèses même avec `fmt=json` (format JSONP hérité) —
  `parseHockeyTechJson()` les retire avant `JSON.parse`.
- Saison par défaut : la plus récente saison "Regular Season" qui a des matchs joués
  (`resolveSeason()`, `app/app/statistiques/ahl/page.tsx`) — la saison AHL à venir apparaît
  dans la liste avant même son coup d'envoi (ex : 2026-27 visible dès septembre, débute le
  2026-10-02), donc un simple "plus récente saison" afficherait un classement vide en
  pré-saison.
- Page `/statistiques/ahl` volontairement plus simple que `/statistiques` (LNH) : pas de
  recrues ELC, séries ni indicateurs de forme — les joueurs AHL ne sont pas nécessairement
  liés à un `player` de la base (identifiants HockeyTech, pas `nhl_id`). Le badge "R" utilise
  le champ `rookie` propre à l'API AHL (statut recrue au sens de la ligue), pas
  `rookieProtection.ts` (règle du pool, sans rapport).
- **Indicateur de disponibilité (David, 2026-09-17)** — pastille verte/grise comme sur
  `/statistiques`, réutilise `fetchTakenPlayers()` (`app/lib/takenPlayers.ts`, partagé avec
  `/statistiques` et `/statistiques/projections`) : tout joueur présent dans un alignement de
  la saison active (`pooler_rosters` non libéré, tous `player_type` confondus — donc un
  prospect en banque de recrues compte comme "pris"). Côté LNH, jumelage par `nhl_id` d'abord
  (2026-10-05 — le nom ratait « Mitch »/« Mitchell » Marner), nom en repli seulement. Matching sur le nom complet uniquement (les joueurs AHL n'ont pas de
  `nhl_id`/`player.id` fiable pour un matching plus robuste) — un homonyme improbable
  afficherait un faux positif, risque jugé acceptable.

**Cache des statistiques LNH et AHL (David, 2026-11-16)** : `STATS_CACHE_SECONDS` = 1 h
(`app/statistiques/page.tsx`, `lib/ahl-stats.ts`). L'ancien cache de 24 h laissait les stats plus
d'une journée en retard (blanchissage de Levi absent) — ne pas le rallonger. Réponses de 353 Ko
(patineurs) et 30 Ko (gardiens), sous la limite de 2 Mo du cache de Vercel.

**Saisons passées sur `/statistiques` (LNH) — David, 2026-09-17, corrigé le même jour :**
- Sélecteur de saison (`recentNhlSeasons()`, `app/lib/nhl-stats.ts`) — 15 dernières saisons
  générées par calcul pur (pas d'appel réseau ; l'API stats NHL publique couvre déjà tout
  l'historique). Uniquement en mode "Saison régulière" (`?saisonNhl=20242025`) — le mode
  "Séries" reste lié aux choix réels du pool des séries pour la saison active, pas un
  historique navigable ; le sélecteur est caché dans ce mode.
- Badge recrue ELC et séquences de forme masqués dès qu'une saison autre que l'active est
  sélectionnée (`showTimeSensitiveOverlay` dans `StatsTable.tsx`) — ces deux-là reflètent
  l'état *actuel* (contrat en cours, forme récente), trompeur pour une saison passée.
  `fetchRookieNames()`/`fetchStreaksForStats()` ne sont même pas appelées dans ce cas (évite
  le travail inutile). Message d'avertissement affiché à la place.
- **La pastille de disponibilité, elle, reste toujours affichée** peu importe la saison
  consultée (David a repéré l'incohérence : elle était d'abord masquée elle aussi, alors
  qu'elle répond à "ce joueur est-il pris *aujourd'hui*", une question qui ne dépend pas de la
  saison de stats regardée — contrairement au statut recrue/à la forme récente). Même
  comportement que sur `/statistiques/ahl`, qui n'a jamais masqué sa pastille selon la saison
  choisie. `fetchTakenPlayers()` est donc appelée sans condition de saison.

**Comparaison avec Marqueur.com (`app/lib/marqueur.ts`) — David, 2026-10-05 :**
- David tient les alignements à la main sur Marqueur (`MARQUEUR_URL`) pour repérer nos bogues.
  `/admin/effectifs?tab=marqueur` (lien direct « Comparaison Marqueur » dans le menu Admin) lit les pages **publiques** du pool (`stats_03.php`, une par
  pooler, sans connexion) et liste les écarts : alignements (actifs = lignes `tr`, réservistes =
  lignes `trj`) et points par joueur actif. **Lecture seule, à sens unique** — ne jamais faire
  écrire Cap Crunch dans Marqueur : il reproduirait nos erreurs au lieu de les révéler.
- Les écarts d'alignement servent de liste « à reporter sur Marqueur » (avec le dernier
  `roster_change_log` du joueur comme contexte) ; elle se vide seule quand les deux concordent.
- **Garde-fous de lecture** (2026-10-06, après 254 faux écarts un soir de matchs) : une page sans
  bloc « SOMMAIRE » ou un alignement de moins de 15 joueurs = lecture ratée (`error`, jamais mise
  en cache). Sans ça, le « TOP 10 en direct » de la colonne de droite passait pour l'alignement.
- Ligne rouge `trr` sur Marqueur = ancien actif retiré des actifs (période fermée, points gardés) :
  concorde avec tout statut non actif ici, ou avec un joueur parti (David, 2026-10-06 — Sanderson).
- **Regroupement par panier** (David, 2026-10-21) : chaque écart d'alignement va dans le panier de
  son dernier mouvement (`roster_change_log` de même `changed_at` pour le pooler — un lot de
  Gestion d'effectifs partage la même date), du plus ancien au plus récent ; sorties des actifs
  jumelées aux entrées par position (A/D/G), joueurs déjà concordants du panier en gris. Écarts
  sans mouvement → « Autres écarts » (`moveGroups`/`otherGaps`, `MarqueurReportView.tsx`).
  Depuis le 2026-11-15, un panier s'affiche **au complet** : un joueur qui a rebougé après y reste
  en gris avec « Ensuite : <son mouvement suivant> » (`MarqueurMoveItem.nextMove`) — sinon le panier
  paraissait déséquilibré (cas Kasper de Vincent, 10 nov.). Un panier sans écart est aussi affiché
  (gris, `linkOnly`) quand un joueur y passe entre deux paniers affichés, sans cascade au-delà
  (réactivation de Svechkov le 10 nov., entre ses paniers du 7 et du 11).
- **« À saisir depuis ta dernière mise à jour »** (David, 2026-11-16), en haut de l'onglet : paniers
  du Journal des activités (`journalCards.tsx`, mêmes cartes que `/journal-transactions`) dont
  l'id de transaction dépasse `app_settings.marqueur_synced_tx_id`, par pooler ; bouton « Marqueur
  est à jour » (`markMarqueurSyncedAction`) = id de la dernière transaction affichée (jamais
  l'heure du clic, jamais reculé). Repère par id, pas par date : un mouvement saisi après coup avec
  une date passée y paraît quand même. Sans repère : 7 derniers jours. Migration
  `marqueur_synced.sql`.
- **Moment d'effet affiché** (David, 2026-10-28) : date sans heure (`T12:00:00Z`) → « avant les
  matchs du jour » ; heure précise → l'heure, plus « avant les matchs du jour » si aucun match des
  équipes des joueurs du panier n'était commencé (`fetchGameStartsByDay()`, horaire LNH par
  semaine, cache 1 h ; équipe actuelle du joueur). Horaire indisponible → l'heure seule.
- Chaque écart de points porte sa **preuve LNH** (`fetchNhlProof()` : total selon le pointage du
  pool, détail match par match, lien nhl.com) et un verdict — Cap Crunch a raison / Marqueur a raison.
- Marqueur n'a pas de LTIR : LTIR ici ↔ réserviste là-bas = concordant. Recrues en banque non
  comparées (lues dans `pooler_rosters`, `buildStandings()` omettant les recrues jamais actives).
- Jumelage des joueurs par nom exact, puis par nom de famille s'il est unique des deux côtés
  (« Mitch »/« Mitchell »). HTML d'un tiers, donc fragile : une lecture ratée donne `error`,
  jamais de faux écarts. Onglet admin : calculé à chaque ouverture (9 requêtes), sans cache.
- **Admin seulement depuis le 2026-10-17** (David — menu Le pool trop chargé) : l'ex-page des
  poolers `/comparaison-marqueur` (2026-10-06) redirige vers l'onglet admin ; sa version en cache
  (`getMarqueurReportCached()`) a été retirée. Aucune entrée de menu : seulement l'onglet Marqueur de
  Gestion des effectifs (doublons retirés). Lien vers Marqueur.com : carte de l'accueil et bouton en
  haut de `/poolers/[id]`, où le sélecteur de pooler (`PoolerSwitcher`, grand format) sert de titre.

**Tâches planifiées — GitHub est en retard, Vercel déclenche (David, 2026-10-06) :**
- Les `schedule` de GitHub Actions partent avec 3 à 8 heures de retard pour ce dépôt, et certains
  passages sont sautés (constaté sur toutes nos tâches ; « best effort » selon GitHub). Changer
  l'heure du cron ne règle rien : l'import des points partait vers 8 h ET quelle que soit l'heure.
- Pour ce qui doit être à l'heure : `crons` dans `app/vercel.json` → route `app/api/cron/*` →
  `dispatchWorkflow()` (`lib/githubDispatch.ts`, `workflow_dispatch`, démarre en quelques
  secondes). En place pour l'import des points (`/api/cron/stats`, 6 h UTC → `regular_stats.yml`).
  Les `schedule` GitHub restent comme filet de sécurité (imports idempotents).
- **Filet manuel** : panneau « Mises à jour automatiques » de `/admin/donnees`
  (`DataUpdatesPanel.tsx`, liste dans `lib/dataUpdates.ts`) — dernière exécution et résultat de
  chaque tâche, bouton « Lancer maintenant ». Toute nouvelle tâche planifiée s'y ajoute.
- Route protégée par `CRON_SECRET` (Vercel l'envoie en `Authorization: Bearer`), exclue de
  l'authentification de `proxy.ts` (`api/cron` dans le `matcher`), et inactive hors prod
  (`getAppEnv()`) — staging déploie le même `vercel.json`. Forfait gratuit Vercel : un passage par
  jour par cron, à l'heure près. Variables requises en prod : `CRON_SECRET`, `GITHUB_WORKFLOW_TOKEN`.

**Signatures et échanges de la LNH (`app/lib/nhlTransactions.ts`, `nhl_transaction_alerts`) —
David, 2026-10-08 :**
- But : avertir l'admin qu'il faut rafraîchir les salaires. **Le scraping de PuckPedia ne tourne
  qu'en local** (`run_pipeline_staging.ps1`, Selenium + Chrome) : Cloudflare refuse toute lecture
  par un serveur (403 constaté). `import.yml` (bouton « Salaires, contrats et repêchages » et
  push des CSV) ne fait que **réimporter les CSV du dépôt**, sans relire le site. Il faut donc
  que les CSV soient poussés après un pipeline prod (`push_salaires.py`, automatique), sinon le
  prochain import remet les anciens salaires (Edvinsson, 2026-12-07 — l'horaire du lundi a été retiré pour ça).
- Deux sources lisibles par un serveur, les deux nécessaires : flux public d'ESPN
  (`site.api.espn.com/.../nhl/transactions` — signatures, prolongations, échanges ; rappels AHL,
  blessés, ballotage et essais écartés) et alignements de l'API de la LNH (`/v1/roster/<code>/current`)
  comparés à `players.team_id` (clé `equipe|nhl_id|équipe`, signalé une seule fois). ESPN n'a
  jamais listé l'échange Marchenko–Knies ; les alignements le montraient.
- Détection paresseuse (`syncNhlTransactions()`, accueil via `after()`, au plus une fois par
  heure pour tout le site, `lib/homeSyncs.ts`). Nouveautés → push + courriel aux admins, lien vers `/admin/donnees`. Première lecture
  (table vide) : enregistrée sans avis. Aucun avis depuis un poste local.
- Carte « Signatures et échanges dans la LNH » sur l'accueil (7 jours, 10 lignes, lue dans la
  table), surlignée quand un joueur nommé appartient à un pooler. Descriptions d'ESPN en anglais,
  telles quelles (choix de David).

**Joueurs dans la Ligue américaine (`player_ahl_assignments`, badge « AHL ») — David, 2026-11-04 :**
- Règle : dans l'alignement actuel d'un club de l'AHL (HockeyTech `view=roster`) **et** dans aucun
  alignement actuel de la LNH. L'absence d'un alignement de la LNH seule ne suffit jamais : des
  blessés de longue durée en sont retirés (Larkin, Barzal, Domi, vérifié le 2026-11-04).
- `python_script/scrape_ahl_assignments.py` une fois par jour (`ahl_assignments.yml`, panneau
  « Mises à jour automatiques ») : club affilié déduit des données, jumelage `match_player()` par nom
  + club affilié, nom seul seulement si l'âge concorde. N'écrit que les changements.
- App : `fetchAhlByPlayerId()`/`fetchAhlByNhlId()` (`app/lib/ahlAssignments.ts`, en cache selon
  `data_versions` clé `ahl`) et `AhlBadge` (`components/AhlBadge.tsx`). Jamais d'appel à HockeyTech
  ou à la LNH depuis une page pour ça. `since` = premier passage où le joueur a été vu (vaut la date
  du premier import pour les joueurs déjà en AHL ce jour-là : ne pas l'afficher comme date de renvoi).
- **Laissés de côté** (« healthy scratch », même script, `player_lineup_status`) : matchs consécutifs
  de son équipe (calendrier LNH, déjà importés dans `player_game_logs`) non joués depuis son dernier
  match **et** depuis `on_roster_since` (arrivée dans l'alignement — un rappel ou un échange repart à
  zéro). Badge texte « Scratch N » (`BenchBadge` — l'icône de banc d'origine passait pour une
  clôture, retour d'un pooler, 2026-11-04). L'app (`app/lib/lineupStatus.ts`) applique les seuils
  `app_settings.scratch_skater_games`/`scratch_goalie_games` (2/5, Configuration → Général) et
  retire les blessés. Cache selon les versions `lineup` et `injuries`.

**Next.js 16 :**
- Utiliser `proxy.ts`, PAS `middleware.ts`
- Rester compatible avec les conventions Next.js 16

**Lectures de la base — ne jamais relire ce qui est déjà connu (David, 2026-10-14) :**
La prod tourne sur une machine Nano : son CPU a saturé le 2026-10-14 à cause d'une seule requête
(dernier match des blessés) qui relisait tous les matchs de chaque joueur à chaque affichage.
Préoccupation **permanente** (David, 2026-10-18 — « je veux que l'app reste stable ») : dès le plan
d'une fonctionnalité, dire d'où viennent les données et comment elles sont mises en cache, appels
externes (API LNH) compris.
Règles obligatoires pour toute nouvelle lecture, et à appliquer quand on touche une lecture existante :
- **Toujours borner** une lecture d'une table qui grossit (`player_game_logs`, `roster_change_log`,
  `transactions`, stats, journaux…) par une colonne **indexée** : saison, date, identifiant. Un
  filtre qui ne réduit les lignes qu'après la lecture (ex. `game_start_time` sans saison ni
  `game_date`) ne compte pas. Vérifier qu'un index couvre le filtre (`supabase_migrations/`), sinon
  en ajouter un.
- **Ne pas recalculer à chaque visite** ce qui ne change qu'à un import ou à un mouvement
  (classement, blessures, stats) : mettre en cache avec la version de `data_versions` dans la clé
  (`getDataVersion()`, `app/lib/dataVersion.ts`) — des triggers Postgres l'incrémentent à chaque
  écriture dans les tables sources (`supabase_migrations/data_versions.sql`), y compris depuis les
  imports Python. Nouvelle donnée en cache → nouvelle clé + triggers sur ses tables sources.
  Classement : toujours `getStandings()`, jamais `buildStandings()` directement ; blessures :
  `fetchInjuriesByPlayerId`/`ByNhlId` (déjà en cache).
- **Ne lire que les colonnes et les lignes utiles** : pas de `select('*')` ni de chargement
  complet d'une table pour en filtrer une partie en JavaScript.
- Après une livraison qui touche des requêtes : relire `pg_stat_statements` en prod (requête dans
  `SUIVI_PROJET.md`, session 2026-10-14) — toute requête au-dessus de ~100 ms en moyenne ou
  appelée à chaque visite est à revoir.

**Sondages côté navigateur — CPU Vercel (David, 2026-10-30)** : le forfait gratuit donne 4 h de
« Fluid Active CPU » par mois pour la prod ET staging ; au-delà, les projets sont mis en pause. À
90 % le 2026-10-30, surtout à cause d'onglets oubliés qui relançaient un calcul serveur chaque
minute, jour et nuit. Tout rafraîchissement périodique passe par `startVisiblePolling()`
(`components/visiblePolling.ts`) : rien quand l'onglet est caché, relecture au retour. Intervalles :
« À faire » 5 min (un seul sondage partagé, `usePoolerTodo`), « Approbations » 2 min, En direct
2 min, discussion d'échange 1 min ; sondages plus courts seulement pendant un repêchage. Préférer
un rafraîchissement déclenché par l'action (`refreshPoolerTodo()`) ou une notification push.

**Supabase :**
- La legacy anon key est plus fiable que `sb_publishable_`
- La logique RLS autour de `is_admin()` est sensible — modifier avec prudence
- **Pagination `.range()` : toujours un tri unique** (finir par `.order('id')`, en TypeScript
  comme en Python). Sans tri, ou avec un tri non unique (ex : `last_name` seul), Postgres peut
  renvoyer les ex æquo dans un ordre différent d'une page à l'autre → doublons et lignes
  manquantes (bug de la recherche Mode init, 2026-09-29).
- **Pas d'embarquement PostgREST sans clé étrangère** (`poolers!pooler_id (name)`, etc.) : le projet
  n'en crée pas (règle « No FK »), et PostgREST refuse alors **toute** la requête (PGRST200) — un
  code qui ignore `error` affiche une liste vide sans rien signaler. Ça marche seulement sur les
  vieilles tables qui ont une FK ; pour une nouvelle table, lire les noms dans une requête à part.
  Repéré le 2026-12-27 : la carte « Changements programmés » n'avait jamais pu s'afficher.

**Python :**
- **N'écrire que ce qui a changé (David, 2026-10-12)** : le plan gratuit de Supabase limite les
  écritures disque, et un upsert ou un « effacer puis réinsérer » réécrit même une ligne
  identique. Les imports quotidiens avaient épuisé ce budget (app très lente). Tout import
  relit l'existant et passe par `python_script/db_diff.py` (`diff_rows`, `fetch_all`,
  `rows_differ`) — jamais de remplacement complet d'une table à chaque passage.
- `csv_path` doit être relatif à `BASE_DIR` (requis pour GitHub Actions)
- **Corrections manuelles du cap hit (David, 2026-10-26)** : `python_script/source/cap_overrides.csv`
  (`Joueur;Saison;Cap;Raison`), appliqué par `appliquer_corrections_cap()` dans `import_supabase.py`
  après la fusion des doublons — jamais en éditant les CSV scrapés (écrasés au prochain scraping).
  Ex. : Hellebuyck 2026-27 à 8,5 M$ (PuckPedia : 8 098 182 $ chez NJD). Retirer une ligne caduque.
- **Blanchissages (David, 2026-10-25)** : valeur officielle `shutouts` du game-log de chaque gardien
  (`enrich_goalie_stats`, les 4 imports). Sans game-log (échec de lecture) et dans le pointage en
  direct (`liveNight.ts`) : déduit du boxscore — 0 but accordé, décision, **seul gardien de son
  équipe à avoir joué**. Jamais « 60:00 de jeu » : Kochetkov (59:50, retiré pour un 6e attaquant)
  perdait son blanchissage. Vérification : comparer `player_game_logs` au game-log LNH (audit du
  2026-10-25 dans `SUIVI_PROJET.md`).
- **Filet de sécurité des salaires (David, 2026-10-26)** — un salaire déjà connu ne devrait pas
  changer d'un import à l'autre. (1) `compare_salaires.py` (étape 1b de `run_pipeline.py`, lecture
  seule) : compare le salaire **après la même fusion que l'import** entre `PuckPedia_update.csv`
  et la version du dépôt, joueurs d'un pooler en premier — à lire avant de pousser les CSV.
  (2) `import_supabase.py` (`detecter_salaires_modifies`) inscrit chaque cap d'une saison active
  ou future qui change de valeur, ou passe à vide, dans `contract_change_alerts` (une nouvelle
  signature, vide → montant, n'est pas signalée). L'app avise les admins (push + courriel, une
  fois par lot, vérifications horaires de l'accueil, `lib/contractChangeAlerts.ts`) et les liste
  sur `/admin/donnees` (« Salaires modifiés », bouton Vu). (3) `scrape_puckpedia.py` sort en code
  d'erreur si une équipe n'a pas pu être rafraîchie → le pipeline s'arrête avant l'import ;
  relance ciblée : `python scrape_puckpedia.py --equipes CAR,NJD`.
- **Rachats de contrat (2026-10-26)** : le scraper ignore la section « Buyout & Cap Charges »
  (titre de section = `<div class="font-bold">` le plus proche, pas un `<h…>`). Sinon
  `fusionner_doublons` prend le rachat pour un salaire retenu et l'additionne au contrat actuel.
- **Scraping incomplet (2026-10-25)** : une équipe dont la page échoue deux fois est **sautée**
  (« HTML introuvable, équipe ignorée ») et garde son ancien CSV. Toujours passer par
  `./run_pipeline_staging.ps1` (journal dans `python_script/logs/`). Depuis le 2026-10-26, le
  scraper s'arrête alors en erreur : relancer les équipes indiquées avec `--equipes`.
- **Gardiens substituts (David, 2026-10-18)** : la feuille de match de la LNH liste les deux
  gardiens habillés ; un gardien à `toi` 0:00 n'est **pas** un match joué et ne doit jamais créer
  de ligne `player_game_logs` (4 imports : `import_regular_stats.py`, `import_playoff_stats.py`,
  `backfill_regular_game_logs.py`, `backfill_playoff_game_logs.py`). Lignes fantômes déjà en base :
  `cleanup_goalie_backup_logs.py` (dry-run, `--apply`, `--season`, `--game-type` ; supprime
  seulement une ligne à zéro absente du relevé officiel) — roulé en prod le 2026-10-18.
- **Scraping PuckPedia et fenêtres Chrome (David, 2026-10-13)** — `scrape_puckpedia.py` : une seule
  fenêtre à la fois. `chromedriver` plante par moments (Chrome 155) et, sous Windows, sa fenêtre
  Chrome lui survit : toujours fermer par `tuer_driver()` (arbre de processus par ctypes,
  `tuer_arbre()` ; PID de Chrome mémorisé par `get_driver()`), jamais `taskkill /T` (WMI, trop
  lent sur un poste chargé) ni `quit()` seul. Une fiche joueur en échec est relue dans une fenêtre
  fraîche (`recuperer_salaires_reels()`) : sans elle, le cap hit **réduit par la rétention** est
  importé. Avant d'importer, vérifier la fin du scraping : aucune équipe « PÉRIMÉE », aucune fiche
  « cap hit RÉDUIT conservé ».
- L'environnement virtuel est dans `python_script/venv/` (ne pas committer)
- Surnoms/translittérations de prénoms (« Mitch »/« Mitchell », « Matt »/« Matthew »,
  « Dmitriy »/« Dmitri »...) : `python_script/name_aliases.py`, partagé par `import_supabase.py`,
  `import_drafts.py` et `projections_common.py` (repli après échec du jumelage exact).
  `import_supabase.py` fusionne aussi les doublons d'alias déjà en base
  (`merge_alias_duplicates`, garde la fiche avec nhl_id/contrats). Nouvel orphelin repéré →
  ajouter la variante dans `FIRST_NAME_ALIASES` plutôt que de corriger à la main.
- Homonymes de la **même équipe** (les deux Elias Pettersson de Vancouver, 2026-10-06) : deux fiches
  aux `nhl_id` différents ne sont jamais fusionnées (`distinct_people()`, `import_supabase.py`), et
  une ligne du CSV est rattachée par l'âge quand la clé nom|équipe désigne deux fiches.
- `import_drafts.py` jumelle d'abord par `playerId` de l'API NHL (= `players.nhl_id`), puis par
  nom en écartant toute fiche au `nhl_id` différent (homonymes — ex : Jack Hughes NJD/LAK), et
  efface le repêchage d'une fiche qui porte le choix d'un autre `nhl_id` (2026-10-01).

**Courriels (`app/lib/email.ts`) :**
- **Courriel = remplacement de la push** (David, 2026-11-15, toute l'app) : `sendEmailToIds`/
  `sendEmailToAll` n'envoient qu'aux poolers sans aucun abonnement push (`push_subscriptions`) ;
  avec la push, la push seule. La case « courriels » de `/compte` a été retirée
  (`poolers.notif_email` n'est plus lue). Tout nouvel avis : push **et** courriel aux mêmes
  destinataires, jamais un courriel seul (il n'atteindrait personne qui a la push).
- Envoi via SMTP Gmail (compte personnel de David), pas un service transactionnel — décision du
  2026-09-10 après avoir découvert que Resend en mode sandbox (aucun domaine vérifié) ne livrait
  qu'à l'adresse du propriétaire du compte Resend, et que David ne souhaite ni acheter ni gérer
  un domaine. Variables d'environnement `GMAIL_USER`/`GMAIL_APP_PASSWORD` (mot de passe
  d'application Google, configurées séparément dans les deux projets Vercel).
- Contrainte Gmail : le `from` doit obligatoirement être l'adresse authentifiée — les courriels
  partent visiblement de l'adresse Gmail de David, pas d'une adresse "Cap Crunch" dédiée, et ce
  n'est pas contournable sans un domaine "Send As" vérifié.
- **Liens toujours absolus** (David, 2026-10-03) : `emailLinkHtml(path)` / `absoluteUrl(path)`
  (`app/lib/siteUrl.ts`) — un `href` relatif s'affiche comme du texte non cliquable dans un
  client de courriel. Ne jamais construire un lien de courriel à la main.
- **Tester en staging** (David, 2026-10-05) : `EMAIL_REDIRECT_TO`, définie dans le projet Vercel
  de staging seulement, envoie tous les courriels à cette adresse (objet préfixé
  « [Test → destinataires prévus] », mêmes destinataires qu'en prod) — les comptes
  `@staging.test` n'existent pas. Ne jamais la définir en prod.
- Toujours envoyer une version texte brut en parallèle du HTML (`htmlToText()`) — un courriel
  HTML-only envoyé par script depuis un compte personnel est un signal antispam classique,
  confirmé en pratique par un test tombé dans les pourriels avant ce correctif.
- Limite connue et assumée : le risque de classement en pourriel n'est jamais nul avec un compte
  personnel (contrairement à un domaine vérifié) — compromis accepté sciemment par David.

**Transactions proposées entre poolers (`app/lib/tradeOffers.ts`) — David, 2026-09-21 :**
- Un pooler propose un échange de joueurs (actif/réserviste/recrue) et/ou de choix de
  repêchage à un autre pooler (onglet **Échanges** de `/gestion-effectifs`, à côté de
  Mouvements/Ballotage — visible seulement sur la vraie page pooler, pas dans le hub admin
  `/admin/effectifs?tab=mouvements`, où il n'y a pas de `selfPoolerId` fiable). Flux : pooler
  visé accepte/refuse (pas de contre-offre en v1) → si accepté, l'admin approuve/rejette
  (onglet **Approbation** de `/admin/effectifs`, `TradeApprovalManager.tsx` — onglet dédié
  depuis le 2026-09-21, David ayant trouvé "Conformité cap" pas assez explicite pour ça) → si
  approuvé, **rien n'est encore transféré**.
- **Tout-ou-rien pour les deux (David, 2026-09-21)** : après l'approbation admin, les deux
  poolers ont `app_settings.trade_completion_days` jours (défaut 3) pour confirmer que le
  résultat entre dans leur masse/composition (12/6/2 + cap, via `validateRosterLimits` — les
  recrues et choix ne comptent pas, comme partout ailleurs). Chacun ajuste au besoin via
  Mouvements avant de confirmer. **Rien n'est écrit dans `pooler_rosters`/`pool_draft_picks`
  avant que les DEUX aient confirmé** — l'échange s'exécute d'un coup (`executeTradeOffer()`)
  seulement à ce moment-là. Si le délai passe avant que les deux confirment, l'échange est
  annulé pour les deux (`status='cancelled_expired'`) — aucun rollback nécessaire puisque rien
  n'a jamais été écrit ; à refaire au besoin. Résolution paresseuse
  (`resolveExpiredTradeOffers()`), même patron que le ballotage.
- **Heure d'effet (David, 2026-10-14)** : la seconde confirmation ; si un match d'un joueur
  impliqué (échangé ou visé par un ajustement) est déjà commencé ce jour-là, tout l'échange prend
  effet le lendemain à 8 h ET — même règle que Gestion d'effectifs (`computeBatchEffectiveDate`,
  `lib/gameDayLock.ts`), appliquée dans `executeTradeOffer()`.
- **Joueur sur LTIR échangeable** (David, 2026-10-05) — aussi affichable au marché des échanges
  (`listTradeableAssetsAction` inclut `ltir`). Chez le donneur il reste hors masse et hors
  composition ; chez le receveur il arrive **actif ou réserviste** (`chosen_type`, comme tout joueur
  qui n'est pas une recrue) et compte dans la validation 12/6/2 + cap. Encore blessé → le receveur
  refait sa propre demande de LTIR (avec ou sans signature), approuvée par l'admin. Le suivi de
  retour au jeu (`ltir_return_watch`) se ferme tout seul chez le donneur.
- Une recrue échangée reste une recrue chez le receveur (`rookie_type`/`pool_draft_year`
  transférés tels quels) — aucun choix actif/réserviste à faire, aucun impact cap/composition.
  Un choix de repêchage transfère juste `pool_draft_picks.current_owner_id`. Seuls les joueurs
  actif/réserviste ont un type à choisir à la confirmation (`chosen_type` sur
  `trade_offer_items`) et comptent dans la validation 12/6/2 + cap. Depuis le 2026-10-26 (David) :
  un joueur reçu encore protégé chez le donneur (`isRookieProtected`) peut aussi arriver en
  « Banque de recrues » (`chosen_type='recrue'`, hors masse/composition), et l'étiquette
  `rookie_type`/`pool_draft_year` suit toujours le joueur échangé (avant, un actif la perdait).
- **Ajustements supplémentaires à la confirmation (David, 2026-09-22)** — Mouvements exige
  TOUJOURS exactement 12/6/2 à la soumission (`validateRosterLimits`), donc un pooler ne peut
  pas y libérer un joueur "pour faire de la place" avant que l'échange ne s'exécute (tomberait
  à 11 attaquants, refusé). La confirmation (`confirmTradeReady`) accepte donc en plus un
  tableau `TradeExtraAction[]` (libération ou changement de statut actif↔réserviste d'un joueur
  du pooler NON impliqué dans l'échange lui-même) — stocké sur `trade_offers.
  proposer_extra_actions`/`target_extra_actions` (JSONB), validé dans le même état final
  simulé que les items de l'échange, et appliqué avec eux à `executeTradeOffer()` seulement une
  fois les deux poolers prêts. UI : section "Si ça ne rentre pas encore, ajuste au besoin" dans
  l'onglet Échanges, pas besoin d'aller dans Mouvements séparément. **`return_ltir`** (David,
  2026-11-10) : ramener un joueur de sa LTIR (actif ou réserviste), compté dans l'état final ;
  refusé sous la durée minimale sur LTIR (`duree_min_ltir_jours`, sans l'exception un pour un de
  Mouvements), date de déblocage affichée (`TradeableItem.ltirUnlockDay`) ; journal `retour_ltir`.
  `change_status` refusé à la confirmation s'il ne vise pas un actif/réserviste (trou : un joueur
  LTIR passait sans validation). Couvre aussi
  `demote_to_recrue`/`promote_recrue` (David, 2026-09-22, éligibilité corrigée le même jour) —
  retourner une recrue encore protégée en banque ou en activer une aide souvent à rester
  conforme sans avoir à libérer quelqu'un pour de bon. **Éligibilité au retour en banque =
  même formule "fraîche" que `deactivate()`/`getPoolerRosterAction`
  (`gestion-effectifs/actions.ts`) : `is_rookie`, `draft_year` dans la fenêtre de 5 saisons, ou
  statut ELC** — PAS `rookie_type` déjà posé sur la ligne (piège trouvé par David en testant :
  un joueur signé directement comme actif alors qu'il était encore sur son ELC n'a jamais
  `rookie_type`, mais reste tout à fait éligible à la banque ; `rookie_type IS NOT NULL` est la
  règle du libre-service pré-saison — `repechage-agents-libres/actions.ts`,
  `submitSelfServiceAction` —, pas celle applicable ici). Classement rétroactif en
  `rookie_type='agent_libre'` au retour en banque s'il n'était encore jamais classé (même
  comportement que `deactivate()`). L'activation efface `rookie_type`/`pool_draft_year`
  seulement si `isRookieProtectionExpired()` (`app/lib/rookieProtection.ts`) est vraie à ce
  moment précis, sinon préservés — même règle que la promotion admin/self-service.
- **Salaires visibles à toutes les étapes (David, 2026-09-22)** — proposition (déjà en place),
  liste "Mes transactions" (`TradeOfferItemView.capNumber`, total par côté), confirmation
  (ajustements supplémentaires), et approbation admin (`AdminTradeOfferItemView.capNumber`,
  totaux `proposerCapGiven`/`targetCapGiven` sur `AdminTradeOfferView`). L'onglet Échanges
  affiche aussi en permanence la masse actuelle du pooler et l'espace restant sous le cap
  (`TradeOffersTab.tsx`, à partir de `listTradeableAssetsAction`).
- **Aperçu live avant de confirmer (David, 2026-09-22)** — `computeProjection()`
  (`TradeOffersTab.tsx`, JS pur côté client, aucun aller-retour serveur) recalcule à chaque
  interaction (choix de type, ajustement supplémentaire) l'état final projeté : compte
  attaquants/défenseurs/gardiens/réservistes et le cap total qui en résulterait — les joueurs
  déjà donnés/reçus par l'échange ne comptent PAS encore dans l'alignement réel actuel tant que
  l'échange n'est pas exécuté (rien n'est transféré avant que les deux confirment), donc ce
  sommaire (retire les donnés, ajoute les reçus avec le type choisi, applique les ajustements)
  est nécessaire pour avoir l'heure juste avant de cliquer "Confirmer ma part". Même logique
  que `simulatePostTradeRoster` côté serveur (`app/lib/tradeOffers.ts`), dupliquée en JS pour
  un retour instantané — la validation serveur reste la source de vérité à la soumission.
- Écriture directe à l'exécution (pas de réutilisation d'`applyTransactionItems`,
  `admin/transactions/actions.ts`, même raison de cycle d'import que `waiverClaims.ts`) —
  duplique le strict minimum de la logique `'transfer'` déjà en place là-bas (même vocabulaire
  `roster_change_log`, un seul en-tête `transactions` + un `transaction_items` par item pour
  que `/journal-transactions` affiche l'échange comme un tout).
- **Pré-saison (David, 2026-10-03)** : ouvert aussi avant le démarrage, même circuit y compris la
  confirmation par les deux poolers ; tant que `season_started=false`, pas de contrôle de
  conformité à la confirmation et exécution sans historique (`added_at` NULL, pas de
  `roster_change_log`). Gestion d'effectifs n'ouvre alors que l'onglet Échanges aux poolers
  (`tradesOnly`). `/admin/transactions` reste le filet de sécurité.
- RLS `trade_offers`/`trade_offer_items` : lecture publique + admin seulement en écriture,
  même patron que `waiver_claims` — toutes les écritures passent par `createAdminClient()`
  depuis des Server Actions qui font leur propre vérification d'autorisation.

**« Mes listes » — listes privées de joueurs à surveiller (`app/app/listes/actions.ts`,
`app/components/WatchlistPanel.tsx`) — David, 2026-09-27 (retour d'un pooler) :**
- Aide-mémoire par pooler, surtout pour le soir du pool : listes nommées de type `joueurs`
  (agents libres = tout joueur absent des alignements actifs de la saison active) ou `recrues`
  (joueurs du **dernier repêchage LNH** en base, `max(players.draft_year)` — ex: 2026).
  Ordre de priorité (`rank`) et note par joueur.
- La recherche ne propose que des joueurs disponibles. Un joueur pris n'est **pas** retiré de
  la liste : calcul à la volée (`pooler_rosters` actifs de la saison active) → section repliée
  « Déjà pris (par X) » — la liste reste réutilisable si le joueur est libéré.
- Un seul composant, mêmes données partout : `/listes` (les deux types),
  `/repechage-recrues` (recrues, rafraîchi 15 s, saison active seulement),
  `/repechage-agents-libres` (agents libres, 15 s), `/gestion-effectifs` (agents libres, replié),
  `/simulation` onglet Mon alignement (les deux, bouton « Simuler » pour un agent libre →
  `loadPlayerByIdAction` + `addFA`, même chemin que « Analyser » du ballotage).
- Privé, admin compris (voir section 4) — même règle appliquée aux scénarios de simulation,
  dont la politique RLS « Admin gère simulation_scenarios » (lecture de tous les scénarios par
  l'admin via l'API) a été retirée.

**Suivi des blessures LNH + demandes de LTIR (`player_injuries`, `ltir_requests`) — David,
2026-09-23 :**
- **Recoupement 2 sources sur 3 (David, 2026-10-01) — remplace « CBS décide qui est blessé »
  dans les points ci-dessous, gardés pour l'historique** : `player_injuries` contient l'UNION de
  CBS, ESPN et MoneyPuck (`in_cbs` + présence des colonnes `espn_*`/`mp_*`). Un joueur n'est
  considéré blessé (badge, admissibilité LTIR) que si au moins 2 sources le listent
  (`MIN_INJURY_SOURCES`/`countInjurySources()`, `ltirEligibility.ts` ; filtré dans
  `fetchInjuriesByPlayerId`/`ByNhlId`). Une seule source : affiché « À confirmer » sur
  `/statistiques/blessures` seulement. `first_seen_at` démarre dès la première source ; retrait
  quand le joueur a disparu des trois. Les trois dates de retour (`cbs_return_date`,
  `espn_est_return_date`, `mp_return_date`) sont affichées côte à côte (page Blessures,
  approbation LTIR) ; le calcul retient `est_return_date` (CBS, sinon ESPN, sinon MoneyPuck).
- **MoneyPuck (3e source, David 2026-10-01)** : CSV `moneypuck.com/moneypuck/playerData/
  playerNews/current_injuries.csv`, jumelé par `nhl_id` (pas de nom), colonnes `mp_*`. `mp_status` = statut officiel (IR, IR-LT = LTIR
  LNH, IR-NR, DTD, O, DD) ; IR* → admissible LTIR d'office (`isOnNhlIr`, 3e paramètre). Date de
  retour : CBS, puis ESPN, puis MoneyPuck.
- **Sources** : CBS Sports (`cbssports.com/nhl/injuries`, principale — détermine qui apparaît
  dans `player_injuries`) recoupée avec ESPN (`espn.com/nhl/injuries`, secondaire — enrichit
  seulement les joueurs déjà trouvés via CBS, ne détermine jamais seule qui est "blessé").
  TSN écarté (React, aucune donnée dans le HTML initial) ; Yahoo validé utilisable mais pas
  branché (David a choisi CBS+ESPN). ESPN embarque un JSON structuré directement dans la page
  (`window['__espnfitt__']`, clé `injuries` trouvée par recherche récursive plutôt qu'un chemin
  fixe codé en dur — la structure n'est pas garantie stable) : statut canonique
  (`type.description`/`statusDesc`), date de retour estimée (`date`), note datée
  (`description`) — plus fiable à parser qu'un texte libre. `python_script/scrape_injuries.py`
  (ex-`scrape_cbs_injuries.py`), jumelage via `projections_common.py` (même logique que les
  imports de projections CBS).
- **Upsert avec suivi de durée** (remplace l'ancien delete+reinsert complet) :
  `player_injuries.first_seen_at` est préservé d'un run à l'autre tant qu'un joueur reste dans
  la liste CBS — nécessaire pour calculer "day-to-day depuis plus de 14 jours". `est_return_date`
  (DATE, parsée par le scraper depuis le texte CBS ou la date ESPN — motif `Mon D` du type
  "Oct 2", année inférée : si la date semble déjà passée de 200+ jours, c'est l'an prochain, la
  saison LNH étant à cheval sur deux années civiles) est aussi stockée. Un joueur qui sort de la
  liste CBS (guéri) est supprimé, pas juste laissé périmé. Cron quotidien
  (`.github/workflows/injuries.yml`, 16h UTC/midi ET), séparé du pipeline hebdomadaire. Cible
  toujours prod comme les autres scripts.
- **Règle 0 — a rejoué récemment (David, 2026-10-05)** : avant les règles ci-dessous, un joueur
  qui a joué un match de la LNH après `first_seen_at` et depuis moins de
  `app_settings.ltir_recent_game_days` jours (défaut 7) n'est PAS admissible, même sur IR selon les
  trois sources (`playedSinceInjury()` ; `InjuryInfo.backInAction` → badge bleu « De retour au
  jeu »). `fetchLastGameByPlayerId()` (`lib/injuries.ts`) fournit le dernier match ; tout nouvel
  appelant de `computeLtirEligible()` doit passer `lastGameAt` et `gamesMissedSinceLastGame`.
  Levée (David, 2026-12-04, cas Hedman — a joué le 27 nov. puis remis sur la IR) dès qu'il a
  manqué `ltir_relapse_games` matchs consécutifs de son équipe depuis ce match
  (`fetchGamesMissedByPlayerId()`, `player_lineup_status`, cache selon `injuries` + `lineup`).
- **Admissibilité LTIR** (`app/lib/ltirEligibility.ts`, `computeLtirEligible()`) — règles de
  David (resserrées le 2026-09-25), dans l'ordre : (1) mis sur IR par son équipe LNH
  (`isOnNhlIr()` — CBS préfixe "IR." / ESPN "Injured Reserve") → toujours admissible ;
  (2) **absence prévue** de 14+ jours (lendemain du dernier match joué, sinon `first_seen_at`,
  jusqu'à `est_return_date`) ET au moins 2 jours avant le retour → admissible — revu le
  2026-11-01 (David, cas Matheson) : avant, on comptait les jours restants à partir
  d'aujourd'hui, et un joueur annoncé absent « au moins 2 semaines » cessait d'être admissible
  dès le lendemain ; jours civils, heure de l'Est ; (3) **période tampon anti-abus** : absence
  prévue plus courte, moins de 2 jours avant le retour, ou date dépassée depuis moins de 3 jours
  → PAS admissible, même blessé depuis longtemps (il faut voir la blessure se prolonger) ; (4) sinon (pas de date, ou
  date dépassée de 3+ jours et toujours listé) blessé depuis 14+ jours (`first_seen_at`) →
  admissible (couvre le "day-to-day" qui traîne).
- **Seuils paramétrables** (David, 2026-09-25 — sujets à discussion avec les poolers) : 14/14/3/5/2
  ci-dessus sont des défauts (tampon avant retour : 2, `ltir_return_buffer_days`, 2026-11-01) ;
  valeurs réelles dans `app_settings` (`ltir_return_min_days`,
  `ltir_injured_min_days`, `ltir_grace_days`, `injury_disagreement_days`,
  `injury_removal_absence_days`), éditées dans `/admin/effectifs?tab=approbation`
  (`LtirSettingsForm.tsx`), lues par `fetchLtirSettings()` (`app/lib/injuries.ts`) et par le
  scraper pour le délai de retrait. `/aide` (Règlements → Blessures et LTIR,
  `app/app/aide/LtirRulesContent.tsx`) affiche toujours les valeurs en vigueur — ne jamais y
  coder un nombre de jours en dur.
- **Garde-fous du scraper** (2026-09-25) : aucune écriture (code de sortie 1) si CBS renvoie 0
  blessé ou moins de la moitié de ceux en base (page CBS changée) ; un joueur absent de CBS
  n'est retiré (compteur `first_seen_at` remis à zéro) qu'après ~36h d'absence continue
  (`last_seen_at`, 2 runs quotidiens) — un oubli ponctuel de CBS n'efface pas la blessure. Calculé à la volée à chaque affichage (jamais stocké) pour rester
  exact entre deux scrapes quotidiens — `app/lib/injuries.ts` centralise le fetch +
  calcul (`fetchInjuriesByPlayerId`/`fetchInjuriesByNhlId`, une seule requête réutilisée
  partout plutôt que dupliquée dans les 5 endroits qui affichent le badge).
- **Désaccord CBS/ESPN** (David, 2026-09-24) : `est_return_date` = CBS d'abord, ESPN seulement
  en repli (base du calcul LTIR, inchangé) ; la date ESPN est aussi stockée seule dans
  `espn_est_return_date`. Écart de 5+ jours → marqueur ambre « ⚠ CBS≠ESPN » à côté du badge
  (`computeDatesDisagree()`, `ltirEligibility.ts`) — signalé, jamais utilisé dans le calcul.
- **Affichage**, limité aux joueurs `actif`/`reserviste` : badge rouge "Blessé" ou vert
  "Admissible LTIR" selon le calcul (`app/components/InjuryBadge.tsx`, composant partagé) sur
  `/poolers/[id]` (**les deux onglets** qui listent des joueurs — `Masse Salariale`
  (`RosterTable`, indexé par `player_id`) et `Alignement` (`PlayerStatsRow`, indexé par
  `nhl_id` — `PlayerContrib` n'a pas de `player_id` interne). Piège trouvé en corrigeant
  l'absence du badge sur Alignement : la relation embarquée PostgREST `players` sur
  `player_injuries` est un **objet simple**, pas un tableau, pour cette relation many-to-one —
  un premier correctif faisait `[0]?.nhl_id` dessus (toujours `undefined`, aucune erreur), pas
  détecté avant une vérification directe contre Supabase staging (script Python ponctuel) —
  leçon : un cast TypeScript (`as unknown as X`) masque ce genre d'erreur de forme de données,
  seule une vraie requête peut la confirmer. Aussi : étiquette texte dans les `<select>` de
  `/gestion-effectifs`, widget "Blessures dans le pool" sur l'accueil, et page dédiée
  `/statistiques/blessures` (toute la LNH, colonne "LTIR" + filtre "Admissibles seulement").

**Gestion d'effectifs — colonne « Alignement » (David, 2026-10-02)** : `RosterPreview.tsx` affiche
l'alignement du pooler à côté du formulaire, et l'alignement projeté (changements surlignés) dès
que le panier a du contenu — remplace l'ancien bloc « État projeté ». Pooler : 2 colonnes à partir
de `lg` ; admin : 3 colonnes (formulaire, alignement, historique) à partir de `2xl`, l'historique en
pleine largeur dessous entre `lg` et `2xl` (`MovementHistoryPanel` `fullWidth`, 2026-11-05 — il gardait
320 px collés à gauche). Le panneau n'affiche plus les en-têtes de journal « Gestion d'effectifs » et
« Ballotage » (doublons des mouvements déjà listés, `movement-history-actions.ts`). Les onglets
Ballotage et Échanges affichent aussi l'alignement à droite ; dans Échanges, il reflète en direct
la proposition en préparation (`TradeDraft`), et un scénario de `/simulation` peut y être chargé.

**Délai de réactivation (`pool_seasons.delai_reactivation_jours`) — exceptions du 2026-10-08
(David)** : un joueur désactivé (réserve ou LTIR) ne redevient pas actif avant ce délai — réglé par
saison, **3 jours** par défaut (colonne et replis du code, migration
`delai_reactivation_defaut_3.sql`). Admin jamais soumis. **Compté en jours civils, heure de l'Est**
(David, 2026-10-17), pas en heures : désactivé le 17 (date effective, peu importe l'heure) →
activable le 20 dès 0 h ; reporté au 18 (match commencé) → le 21. Toujours passer par
`lib/reactivationDelay.ts` (`isReactivationLocked`, `formatUnlockDay`), serveur et écran. Deux exceptions dans `submitBatchAction`
(`checkReactivationDelay`), calculées sur l'état d'avant le lot : un actif **blessé** (2 sources
sur 3, pas `backInAction`) désactivé dans le même lot débloque une réactivation, un pour un, peu
importe la position — une mise sur LTIR d'un actif dans le lot compte toujours (2026-12-19, oubliée avant) ; un **poste actif déjà vacant** (mise sur LTIR approuvée) peut être comblé par
un joueur verrouillé de cette position. Même calcul côté écran (`blockedReactivations`,
`GestionEffectifsManager.tsx`) — garder les deux alignés.
Quatrième exception (David, 2026-11-09) : **lot qui complète un ballotage** — chaque joueur réclamé
ajouté (`type='ballotage'`) permet de réactiver un joueur verrouillé, un pour un, dans ce même lot
seulement (`ballotageCredits` serveur, `ballotageCount` écran). Après un échange, les ajustements faits à
la confirmation (`TradeExtraAction`) ne sont déjà pas soumis au délai.
Troisième exception (David, 2026-10-12) : **annulation le jour même** — un joueur mis en réserve
aujourd'hui (heure de l'Est) se réactive sans délai tant qu'aucun match de son équipe n'a commencé
depuis (`undoableDeactivations()`, `lib/gameDayLock.ts`, horaire LNH ; indisponible → refusé).
Pas pour une mise sur LTIR. Côté écran : `RosterEntry.undoableToday`.
**Remise en banque de recrues** (David, 2026-10-16) : déclenche aussi le délai (`changement_type`
vers `recrue`, filtre partagé `REACTIVATION_DELAY_FILTER`, `lib/gameDayLock.ts`), avec la même
annulation le jour même — avant, banque puis réactivation contournait le délai (Fowler, Vincent).

**Corrections de mouvements des poolers** (`/admin/effectifs?tab=corrections`, `admin/effectifs/correction-actions.ts`
— David, 2026-11-05) : un lot = une transaction « Gestion d'effectifs »/« Ballotage » du journal, jumelée à
ses lignes `roster_change_log` par la date effective (115/115 lots de 2026-27 vérifiés). Trois corrections,
toujours répercutées sur `pooler_rosters` : date effective (8 h ET, refusée si elle croise un autre mouvement
du même joueur), statut de destination d'un mouvement, annulation du lot (arrivée → ligne supprimée et
ballotage remis « à compléter » ; libération → joueur rétabli et ballotage vide supprimé ; statut → ancien
statut ; lignes du journal retirées). Refusé si un joueur du lot a bougé depuis, ou est passé chez un autre
pooler. Alignement non conforme après coup = avertissement, jamais un blocage (admin). Avis push au pooler.
Pas pour les échanges entre poolers.

**Changements programmés** (`lib/scheduledMoves.ts`, table `scheduled_roster_moves` — David, 2026-12-11) :
dans Gestion d'effectifs, « Quand ? Maintenant / Programmer pour le … » : un panier de changements
de statut **seulement** (actif, réserviste, banque de recrues — recrues ajoutées le même jour : retour en
banque si encore protégée, sortie si contrat LNH), pour une date de demain à `app_settings.scheduled_moves_max_days`
(7 par défaut, Configuration → Général), un lot en attente par pooler et par date. Validé en
programmant (alignement actuel + lots en attente plus tôt + ce lot : 12/6/2, plafond, délai de
réactivation jugé **à la date**, sans les exceptions blessé/poste vacant/ballotage), puis de nouveau
à l'application. Appliqué par `runRosterBatch` (`lib/rosterBatch.ts`, cœur de `submitBatchAction`
sorti du fichier `'use server'` pour ne pas être exposé ; auteur = celui qui a programmé) avec
`forcedDate` = la date (8 h ET, avant les matchs) et `asOf` = la date pour les délais. Exécution :
Vercel Cron `/api/cron/scheduled-moves` (5 h 10 UTC, prod seulement) + rattrapage au chargement de
l'accueil (`after`) et de Gestion d'effectifs (avant l'affichage), vérification en cache 10 min.
Réservation `pending → applying` conditionnelle (jamais appliqué deux fois). Échec → `failed`, rien
d'écrit, avis push + courriel au pooler et aux admins ; succès → push au pooler. Annulable jusqu'à
la veille (`cancelScheduledMoveAction`), depuis la carte « Changements programmés » ou le panneau
« À faire » (événement `scheduled-moves-changed` pour rafraîchir la carte) ; **modifiable** jusqu'à la
veille (David, 2026-12-27) : « Modifier » remet le lot dans le panier à sa date, puis
`scheduleMovesAction({ replaceId })` revalide sans l'ancien lot (`validateSchedule({ excludeId })`) et
met la ligne à jour en place, conditionnellement (l'original reste intact en cas d'erreur) ; **tout mouvement immédiat réussi qui touche un joueur d'un
lot en attente l'annule** (`cancelScheduledMovesTouchedBy`, appelé par `submitBatchAction`, donc
aussi à l'approbation d'une demande de LTIR — avis au pooler si l'auteur est un autre). Échanges,
libérations admin, etc. : rattrapés par la validation à l'application. Privé (RLS sans politique) :
le pooler et les admins (onglet Journal complet). « À faire » : lots en attente (info) et refusés
depuis 48 h.

**Journal des lots de Gestion d'effectifs** (David, 2026-10-16) : `submitBatchAction` écrit une
`transactions` par lot (note « Gestion d'effectifs », ou « Ballotage » — la contrainte de
`transaction_items` n'accepte pas `ballotage`, l'onglet est reconnu par la note), un item par ligne
`roster_change_log`, `created_at` = date effective. Conversion partagée : `lib/transactionJournal.ts`.
Lots antérieurs : `python_script/backfill_journal_gestion.py` (dry-run, `--apply`, idempotent).

**Retour au jeu d'un joueur sur LTIR (`app/lib/ltirReturns.ts`, `ltir_return_watch`) — David,
2026-10-05 :**
- Un joueur sur LTIR qui **joue un match de la LNH** (`player_game_logs`, après sa mise sur LTIR :
  dernier `roster_change_log` vers `ltir`, sinon la demande approuvée, sinon `added_at`) doit être
  réintégré par son pooler dans `app_settings.ltir_return_deadline_days` jours (défaut 14, réglé
  avec les autres seuils LTIR). Jusqu'à 23 h 59 ET du dernier jour, délai compté à partir de la
  détection. Pendant le délai, rien ne change : aucun point, salaire hors masse.
- **Règle contournée par l'admin, indiquée publiquement** (`override_note` sur `roster_change_log` et
  `transactions` — David, 2026-11-08) : l'admin n'est jamais bloqué dans `submitBatchAction`, même
  pour son propre alignement, mais chaque règle qu'un pooler n'aurait pas pu passer (durée minimale
  LTIR, délai de réactivation, composition/plafond, budget de signatures, ballotage) est notée
  (`violate()`, `overrideNotes`) et affichée : badge « Règle contournée (admin) » dans l'historique
  de `/poolers/[id]`, panneau des mouvements, Journal des activités ; avertissement à l'admin avant
  et après la soumission. Pas pour l'approbation d'une demande de LTIR (`enforceLimits`). Toute
  nouvelle règle de Gestion d'effectifs passe par `violate()`, jamais un `if (!isAdmin)` muet.
- **Durée minimale sur LTIR** (`pool_seasons.duree_min_ltir_jours`, 14 en 2026-27 — David,
  2026-11-08, cas Levi) : un joueur mis sur LTIR y reste au moins N jours civils (heure de l'Est,
  `reactivationUnlockDay`), même s'il rejoue. `submitBatchAction` refuse un Retour LTIR d'un pooler
  avant la fin, **sauf** si le même lot met sur LTIR (`ltir`/`ltir_sign`) un joueur de la même
  position admissible au LTIR (badge vert, pas « de retour au jeu ») — un pour un ; pour un pooler,
  ce lot passe par l'approbation (demande de LTIR + `extra_actions`). Exception élargie (David, 2026-11-25) : le
  même lot envoie en réserve ou en banque de recrues un actif de la même position blessé (2 sources,
  pas « de retour au jeu ») et pas en AHL — un pour un, effet immédiat (sans approbation). Même règle à l'écran
  (`RosterEntry.ltirSince`, `ltirMinBlocked`). Admin jamais bloqué. Rejoue avant la fin : la date
  limite de réintégration part de la fin de la durée minimale (`deadlineFor`, `lib/ltirReturns.ts`),
  avis qui le dit ; un suivi déjà ouvert avec une date trop tôt est corrigé sans nouvel avis. « Réintégrable
  à partir du … » affiché partout où paraît la date limite (bandeau de Gestion d'effectifs, « À faire »,
  Approbations) via `fetchLtirUnlockDays()` (`lib/ltirReturns.ts`).
- **Le pooler fait le retour lui-même** : action « Retour LTIR » de Gestion d'effectifs ouverte à
  tous (effet immédiat, `validateRosterLimits`), bandeau ambre/rouge avec « Préparer le retour ».
- Notifications push + courriel au pooler **et à tous les admins** : détection, rappel 2 jours
  avant, délai dépassé. Jamais de déplacement automatique : passé le délai, l'admin décide
  (section « Retours de LTIR » du panneau Approbations ; seuls les dépassés comptent au compteur).
- **Rechute avant la réintégration (David, 2026-10-09)** : blessure confirmée (2 sources) apparue
  après son dernier match, **et `app_settings.ltir_relapse_games` matchs consécutifs de son équipe
  manqués** (défaut 2, réglé avec les autres seuils LTIR — un nombre de matchs, pas de jours),
  délai pas encore échu → suivi fermé, retour obligatoire annulé, pooler et admins avisés. Avant
  ce seuil, la date limite continue de courir. Matchs comptés sur le calendrier de l'API de la LNH
  (`countTeamGamesSince`), seulement s'ils ont commencé depuis 18 h (import de nuit des points) ;
  calendrier indisponible → rien n'est annulé. Un nouveau délai complet repart au prochain match : seuls les matchs joués après la
  fermeture d'un suivi « a rejoué » comptent comme un retour (`pastRows`, `runSync`). Délai déjà
  dépassé : pas d'annulation, l'admin décide.
- Joueur plus listé blessé par **aucune** source mais qui n'a pas encore joué : admins seulement
  (`reason='not_injured'`), sans date limite ; passe à `played` au premier match.
- Détection paresseuse (`syncLtirReturns()`), pas de tâche planifiée : accueil (`after()`, au plus
  une fois par heure pour tout le site — `lib/homeSyncs.ts`, cache de données Vercel partagé), Gestion d'effectifs et panneau Approbations. L'index unique partiel
  (un suivi ouvert par joueur) et les mises à jour conditionnelles évitent les notifications en
  double. Suivi fermé (`resolved_at`) dès que le joueur n'est plus sur LTIR chez ce pooler.
  Inactif tant que `season_started=false`.

**Limites de signatures en saison (`pool_seasons.max_signatures_al` / `max_signatures_ltir`,
défauts 10 / 2) — David, 2026-11-03 :** une signature d'agent libre est journalisée
`change_type='signature_agent_libre'`, une signature de remplaçant LTIR (`ltir_sign`)
`'signature_ltir'` (`gestion-effectifs/actions.ts`). **Un seul calcul** :
`getSigningCountsAction()` compte ces deux types dans `roster_change_log` (pooler + saison) — la
limite de Gestion d'effectifs et les compteurs de l'onglet Historique de `/poolers/[id]`
(`PoolerPageTabs.tsx`) doivent rester alignés dessus. Piège corrigé le 2026-11-03 : l'onglet
cherchait encore une `signature_agent_libre` avec `old_type='ltir'` (ancienne forme) et affichait
0 / 2. Tout nouveau `change_type` a besoin d'une étiquette dans `CHANGE_LABEL`/`CHANGE_COLOR`, sinon
le type brut s'affiche.

**Demandes de mise sur LTIR (`ltir_requests`) — David, 2026-09-23 (suite) :**
- **Sans approbation si admissible (David, 2026-12-20)** — remplace « tout LTIR d'un pooler passe par
  une demande » ci-dessous : joueur admissible en ce moment (badge vert, `injury.eligible` et pas
  `backInAction`) → tout le panier s'applique tout de suite par `submitBatchAction` (12/6/2, plafond,
  délais, budget de signatures comme d'habitude). Le serveur revérifie (`lib/rosterBatch.ts`, sauf
  `dryRun` des demandes). Avis dédié aux admins, push + courriel « Mise sur LTIR », lien vers
  `/admin/effectifs?tab=corrections&pooler=<id>` (`lib/adminRosterNotice.ts`). Pas admissible → demande
  d'approbation comme avant (`isLtirDirect()`, `GestionEffectifsManager.tsx`). Pré-saison : inchangé.
- **Actif ou réserviste (David, 2026-10-01)** — remplace « un actif » dans les points ci-dessous :
  les deux peuvent être mis sur LTIR (demande, boutons pré-saison, Gestion d'effectifs). Avec
  LTIR + signature, le remplaçant prend le statut du joueur remplacé. **Retour de LTIR** : statut
  au choix (`returnNewType` : `actif` ou `reserviste`), actif à désactiver en échange facultatif ;
  ouvert aux poolers depuis le 2026-10-05 (voir ci-dessus). L'actif désactivé en échange va en
  réserve, sur LTIR, ou en **banque de recrues** s'il est encore protégé (`deactivateNewType`
  `'recrue'`, option affichée seulement si `recrueEligible` ; `deactivate()` revérifie — David,
  2026-11-05, cas Suzuki/Björck de Vincent).
- Jusqu'ici, `ltir`/`ltir_sign` (mettre un actif sur LTIR, avec ou sans signer un remplaçant)
  étaient marqués `adminOnly` dans `ACTION_DEFS` (`GestionEffectifsManager.tsx`) — un pooler ne
  voyait même pas le bouton, seul l'admin pouvait le faire (en pratique, sur demande hors-app
  du pooler). Rien côté serveur ne vérifiait la blessure de toute façon. David voulait que le
  pooler puisse l'initier lui-même, mais avec l'admin gardant un droit de regard "selon son
  jugement" avant que ça devienne effectif — d'où ce système plutôt qu'une simple ouverture du
  self-service.
- **Flux** : le pooler choisit `ltir`/`ltir_sign` dans Gestion d'effectifs (désormais visibles à
  tous, pas juste l'admin) — au lieu de s'appliquer immédiatement comme les autres actions du
  panier, ces items-là passent par `submitLtirRequestAction` (`gestion-effectifs/ltir-actions.ts`)
  qui crée une ligne `ltir_requests` (`status='pending'`) sans toucher `pooler_rosters`, et
  notifie tous les admins (push/courriel, `sendPushToAdmins`, lien vers
  `/admin/effectifs?tab=approbation`). Le reste du panier (actions non-LTIR) continue de
  s'appliquer immédiatement comme avant. L'admin, lui, garde l'effet immédiat habituel — la
  demande d'approbation ne s'applique qu'aux poolers (`isAdmin` scindé dans `handleSubmit`,
  `GestionEffectifsManager.tsx`).
- **Bandeau "En attente d'approbation"** sur `/gestion-effectifs` (même patron que le bandeau de
  ballotage gagné) avec bouton "Annuler la demande" (`cancelLtirRequestAction`) — le pooler
  reste libre de changer d'avis tant que l'admin n'a pas décidé.
- **Approbation** (`/admin/effectifs?tab=approbation`, nouvelle section sous les transactions
  entre poolers, `LtirApprovalManager.tsx`) : affiche le badge d'admissibilité calculé comme
  aide à la décision. `adminDecideLtirRequestAction` → `decideLtirRequest()`
  (`app/lib/ltirRequests.ts`) réutilise **`submitBatchAction`** (gestion-effectifs/actions.ts)
  plutôt que de dupliquer la logique LTIR/LTIR+signature — tourne avec les droits de l'admin
  connecté (celui qui clique "Approuver"), donc `validateRosterLimits` est sautée comme pour
  toute action admin (l'admin n'est jamais bloqué, même comportement que partout ailleurs).
- **Heure d'effet = celle de la SOUMISSION par le pooler, pas celle de l'approbation** (David,
  2026-09-23, revu le 2026-11-10) — calculée à la soumission par `computeBatchEffectiveDate`
  (heure exacte, ou lendemain 8 h ET si un match d'un joueur touché est déjà commencé — même
  règle que Gestion d'effectifs), enregistrée dans `ltir_requests.effective_at` et passée à
  `submitBatchAction` via `forcedAt` (heure exacte, prioritaire sur `forcedDate`). Avant : jour de
  la soumission à 8 h — rétroactif, et refusé par `checkFutureRosterConflict` quand le joueur
  avait bougé plus tôt le même jour (Point, Jérôme, 2026-11-10). Demande sans `effective_at`
  (antérieure) : `effectiveAtForPastSubmission()` (`lib/gameDayLock.ts`), selon l'heure prévue
  des matchs. Affichage : `fmtLtirEffective()` (`lib/ltirEffective.ts`).
- Si le joueur n'est plus dans l'alignement du pooler au moment d'approuver (libéré/échangé
  entretemps), l'approbation échoue avec un message clair plutôt que d'écrire n'importe quoi —
  l'admin n'a qu'à rejeter cette demande-là.
- Écriture directe via `createAdminClient()`, même patron que `waiverClaims.ts`/`tradeOffers.ts`
  — fichier `gestion-effectifs/ltir-actions.ts` séparé de `actions.ts` (comme
  `waiver-actions.ts`/`trade-actions.ts`) pour éviter un cycle d'import : `lib/ltirRequests.ts`
  appelle `submitBatchAction` (`actions.ts`) à l'approbation, donc `actions.ts` ne peut pas
  importer dans l'autre sens. RLS `ltir_requests` : lecture publique + admin seulement en
  écriture, même patron que les autres tables de ce genre.

---

## 7. Standards de code

- **Titre des pages (David, 2026-10-09)** : les pages du menu n'ont pas de `<h1>` à elles. Le
  bandeau `SectionEyebrow` (`app/components/Navbar.tsx`, monté dans `layout.tsx`) sert de titre :
  icône et couleur de la famille (`SectionIcon.tsx`), nom tiré de l'entrée du menu
  (`PAGE_TITLES` pour un libellé trop court). Une nouvelle page s'ajoute au menu, sans `<h1>` ;
  seules les pages hors menu, l'alignement d'un pooler et les pages admin gardent le leur.
- TypeScript strict — pas de `any` sans justification
- Tailwind CSS uniquement pour le style (pas de CSS inline)
- Composants Server par défaut; `"use client"` seulement si nécessaire
- `async/await` — pas de `.then()` chaîné
- Nommage : composants en PascalCase, fonctions/variables en camelCase, fichiers en kebab-case

**Textes de l'interface — relecture obligatoire (David, 2026-09-30)** : tout texte visible
(JSX, messages d'erreur/succès, notifications push/courriel, `/aide`) suit les règles de la skill
de projet `correcteur` (`.claude/skills/correcteur/SKILL.md`, adaptée de
`skill_Claude/skill_correcteur.md`) : orthographe et accords (vérifier le singulier ET le pluriel
des chaînes dynamiques), espace avant `: ! ? ;`, aucun mot collé ni double espace, pas de point
final sur boutons/titres/libellés courts. **Toujours tutoyer** l'utilisateur (« Clique », « ton
alignement », « tes joueurs ») — pooler comme admin : ce sont tous des amis de David (2026-09-30). Après toute modification de texte JSX, lancer
`cd app && npm run check:jsx-spaces` : SWC supprime l'espace devant un texte qui contient une
entité HTML (`&apos;`, `&middot;`...) et un saut de ligne (« ontune protection ») — correctif
`{' '}`, appliqué automatiquement par `-- --fix`.

---

## 8. Responsive (mobile)

Les pages **admin** sont desktop-only — pas de responsive requis.

**Largeur desktop (David, 2026-09-28)** : `<main>` (`layout.tsx`) plafonne à 1800 px (ex-1280).
Pages denses sans plafond propre (pleine largeur) : `/repechage-agents-libres`,
`/repechage-recrues`, `/draft-center`, `/statistiques` (+ AHL, projections), `/gestion-effectifs`
(admin). Pages de texte/formulaires gardent leur `max-w-*` pour la lisibilité.

**PWA — orientation `any`** (`manifest.ts`, 2026-09-28) : `portrait` bloquait le mode paysage
dans l'app installée — ne pas le remettre.

**Bouton « Vider le cache de l'app »** (`components/ClearCacheButton.tsx`, David, 2026-11-29) — sur
`/compte` et dans `/aide` (Installation) : vide les caches du navigateur, force la mise à jour du
service worker (`registration.update()`), recharge. Ne jamais désinscrire le service worker : ça
couperait les notifications push de l'appareil.

Les pages de **consultation publique** doivent être utilisables sur mobile.
Règle : quand on touche une page de consultation, on la rend responsive en même temps.

- `overflow-x-auto` sur tous les conteneurs de `<table>`
- Masquer les colonnes secondaires sur mobile : `hidden sm:table-cell`
- Pas de layout en colonnes côte à côte sur mobile (`flex-wrap` ou `grid-cols-1`)

**Conventions mobiles établies le 2026-09-28** (chantier validé par David sur téléphone — les
poolers trouvaient le rendu mobile décevant). `sm` (640 px) = frontière portrait/paysage d'un
téléphone : tout ce qui est masqué en portrait revient automatiquement en paysage.
- **Tableau de joueurs** : nom figé à gauche (`sticky left-0 z-10 bg-white` sur la cellule,
  `bg-gray-50` sur le `<th>`) ; si des colonnes précèdent le nom en desktop (#, pastille),
  les masquer en portrait et figer le nom seulement en portrait (`max-sm:sticky max-sm:left-0`)
  pour ne pas les chevaucher. Avec un en-tête déjà `sticky top-0`, le `<th>` du nom prend
  `sticky top-0 max-sm:left-0 z-20`.
- **Équipe (et position) sous le nom** en portrait (`sm:hidden text-[11px] text-gray-400`)
  plutôt qu'une colonne ; la colonne passe `hidden sm:table-cell`.
- Marges `px-2 sm:px-4` sur les cellules ; ne garder en portrait que les colonnes essentielles
  (ex : Projections → Moyenne, Tendance, Progression ; gardiens → V toujours visible).
- **Contenu texte long** (statut de blessure, mouvement du journal) : **fiches** en portrait
  (`<ul className="sm:hidden">`) + tableau `hidden sm:block` — deux rendus des mêmes données.
- Barres d'onglets : `overflow-x-auto` + `whitespace-nowrap shrink-0` sur les boutons.
- Colonne latérale fixe (ex : `MovementHistoryPanel`, `w-80`) : dessous sous `lg`
  (`flex flex-col lg:flex-row`, `w-full lg:w-80`) — sinon elle écrase le contenu principal
  même en paysage. Placée dans une cellule de grille plutôt qu'un flex : `fullWidth`, pour
  qu'elle prenne la largeur de la cellule.
- **Carte secondaire repliée sur téléphone seulement** : `app/components/MobileFold.tsx`
  (David, 2026-10-09 — accueil : activité, marché, blessures, signatures, actualité). Premier
  enfant = en-tête, le reste se déplie d'un toucher ; toujours ouvert à partir de `sm`.
- **Colonne figée** : jamais avec un contenu `whitespace-nowrap` plus large qu'un téléphone — elle
  couvre alors tout l'écran et cache les colonnes qui défilent (Trios et paires, 2026-10-09).
- Légendes et définitions de plus d'une ligne : repliées par défaut sur **tous** les écrans via
  `app/components/CollapsibleLegend.tsx` (David, 2026-10-01 — `StreakLegend`, sources du Draft
  Center, définitions des stats avancées). Ne pas compter sur une infobulle seule pour expliquer
  une colonne.

Pages adaptées selon ces conventions : `/poolers/[id]` (tous les onglets), `/classement` (+
hebdo, mensuel), `/statistiques`, `/joueurs`, `/gestion-effectifs`, `/statistiques/blessures`,
`/statistiques/projections`, `/journal-transactions`, `/poolers`, panneau « Mes listes »,
`/analytique/stats-avancees`, `/analytique/analyse`, `/meilleurs-disponibles`. Pas
encore : `/statistiques/ahl`, `/calendrier`, `/repechage-agents-libres`, `/repechage-recrues`,
`/simulation`.

Pages de consultation : `/`, `/joueurs`, `/statistiques`, `/statistiques/ahl`,
`/statistiques/blessures`, `/statistiques/projections`, `/repechage`,
`/poolers`, `/poolers/[id]`, `/journal-transactions`, `/gestion-series`, `/classement-series`,
`/classement`, `/classement/hebdomadaire`, `/classement/mensuel`, `/meilleurs-disponibles`, `/aide`, `/a-propos`

---

## 9. Page Aide (`/aide`)

`app/app/aide/page.tsx` contient trois sections :
- **Installation** : instructions PWA (ordinateur, iPhone, Android)
- **Guide d'utilisation** : instructions par fonctionnalité (à compléter au fil des livraisons)
- **Règlements** : règles métier du pool visibles par les poolers

**Règle :** lors de l'ajout ou modification d'une fonctionnalité accessible aux poolers,
évaluer si `/aide` (Guide ou Règlements) doit être mis à jour.

**Vidéos de démonstration (David, 2026-10-05)** : chaque entrée de `AideTabs.tsx` accepte
`video: '<lien YouTube>'` (visibilité « Non répertoriée »), affichée dans un lecteur intégré
(`youtube-nocookie.com`) sous le texte. David enregistre sur staging avec les comptes de test.

---

## 10. Workflow Git (automatique)

**Règle de branche : toujours `staging` avant `main`.** `main` déploie directement en
prod (`cap-crunch.vercel.app`) — jamais `staging` en second. Sauf exception déjà
documentée (le pipeline CSV, section 2, qui pousse directement sur `main` par convention
distincte propre aux données), tout changement de code atterrit d'abord sur `staging`.
Règle ajoutée le 2026-08-28 après un déploiement direct sur `main` par erreur (voir
`SUIVI_PROJET.md`).

Après chaque tâche complétée, exécuter **sans demander confirmation** :

```bash
# 1. Mettre à jour SUIVI_PROJET.md et ETAT_PROJET.md (voir section 11)
# 2. Stager tous les changements
git add -A
# 3. Committer avec message conventionnel
git commit -m "type(scope): description en français"
# 4. Pousser sur staging (jamais directement sur main)
git checkout staging   # si pas déjà dessus
git push origin staging
```

**Promotion vers prod (`main`)** : seulement après validation explicite de David sur
staging (« c'est bon », « ça marche », etc.) — jamais automatique, jamais juste parce que
le build/typecheck passe. Une fois confirmé :

```bash
git checkout main
git merge staging --no-edit
git push origin main
git checkout staging   # revenir sur staging pour la suite du travail
```

**Format des commits :**
```
type(scope): description courte en français

Types : feat | fix | docs | refactor | style | chore | test
Exemples :
  feat(rosters): ajout filtre par saison
  fix(admin): correction calcul du cap
  docs(aide): mise à jour guide notifications
  refactor(standings): extraction buildStandings vers lib/standings.ts
```

**Exceptions** (demander confirmation avant de committer) :
- Conflit Git détecté
- Changements dans `schema.sql` ou migrations Supabase
- Modifications de `.env.local` ou variables d'environnement

---

## 11. Documentation automatique

À chaque fin de tâche, mettre à jour `SUIVI_PROJET.md` avec :

```markdown
### AAAA-MM-JJ

**[Type] — description courte** (`fichier/modifie.tsx`, `autre/fichier.ts`) :
- Ce qui a été fait et pourquoi
- Décisions importantes ou compromis
- Commit : `[hash]`
```

**Règles :**
- Ne jamais laisser une session se terminer sans mettre à jour `SUIVI_PROJET.md`
- **Mettre aussi à jour `ETAT_PROJET.md`** (racine) à chaque fin de tâche — instantané que
  David relit pour se rappeler où on en est : état staging/prod, fonctionnalités et leur
  statut de validation, tests restants, migrations à rouler, décisions en attente, backlog.
  Contrairement à `SUIVI_PROJET.md`, ce fichier est **réécrit** (pas un journal) : retirer
  les points réglés, garder court (une page), changer la date « Dernière mise à jour ».
- Si une route, composant ou règle métier change → évaluer si `CLAUDE.md` doit aussi être mis à jour
- `CLAUDE.md` ne change que si une information de **référence stable** change (architecture, stack, conventions, règles métier)

---

## 12. Fichiers importants à connaître

| Fichier | Rôle |
|---|---|
| `app/app/layout.tsx` | Layout global + Navbar |
| `app/app/page.tsx` | Page d'accueil (classement + matchs du jour) |
| `app/components/Navbar.tsx` | Navigation principale (dropdowns) |
| `app/components/SectionIcon.tsx` | Icône et couleur d'accent par famille du menu — sidebar et en-têtes des cartes de l'accueil (2026-10-09) |
| `app/lib/supabase/server.ts` | Client Supabase côté serveur |
| `app/lib/supabase/client.ts` | Client Supabase côté client |
| `app/lib/standings.ts` | Logique classement (`buildStandings`) |
| `app/lib/streaks.ts` | Indicateurs de séquence (badges 🔥✅🧊) |
| `app/lib/appEnv.ts` | Détection local/staging/prod (nom + icônes PWA distincts) |
| `app/app/admin/layout.tsx` | Layout partagé `/admin/*` — injecte le panneau Guide admin |
| `app/components/AdminGuidePanel.tsx` | Panneau Guide admin (bouton flottant, checklist transition de saison) |
| `app/proxy.ts` | Auth + redirections (remplace middleware.ts) |
| `python_script/run_pipeline.py` | Point d'entrée pipeline de données |
| `python_script/sync_staging_to_prod.py` | Synchronise l'historique de roster staging → prod |
| `python_script/generate_backup_tool.py` | Génère `backup/pool_backup.html` (backup manuel hors-ligne) |
| `schema.sql` | Schéma de référence BD |
| `supabase_migrations/` | Migrations SQL historiques |
| `credentials/` | Identifiants poolers générés (staging/prod) — gitignored, jamais commité |

<!-- cce-block-version: 4 -->
## Context Engine (CCE)

This project uses Code Context Engine for intelligent code retrieval and
cross-session memory.

### Searching the codebase

**You MUST use `context_search` instead of reading files directly** when
exploring the codebase, answering questions about code, or understanding how
things work. This is a hard requirement, not a suggestion. `context_search`
returns the most relevant code chunks with confidence scores instead of whole
files, and tracks token savings automatically.

When to use `context_search`:
- Answering questions about the codebase ("how does X work?", "where is Y?")
- Exploring structure or architecture
- Finding related code, functions, or patterns
- Any time you would otherwise read a file just to understand it

When to use `Read` instead:
- You need to edit a specific file (read before editing)
- You need the exact, complete content of a known file path

Other search tools:
- `expand_chunk` — get full source for a compressed result
- `related_context` — find what calls/imports a function

### Cross-session memory — use it actively

This project has persistent memory across Claude Code sessions. **You must
use it both ways: recall before answering, record after deciding.** Memory
that is not recorded is lost; memory that is not recalled does nothing.

**Before answering a non-trivial question, call `session_recall`.**
Especially when:
- The question touches architecture, design, or naming choices
- The user asks "what / why / how did we ..."
- You are about to recommend an approach the team may have already chosen
  or already rejected

Pass a topic phrase, not a single word — e.g. `session_recall("auth flow")`,
not `session_recall("auth")`. Recall is vector-similarity-based, so paraphrases
match. If recall returns relevant entries, lead with them ("Per a prior
decision: ...") instead of re-deriving the answer.

**After making a non-obvious decision, call `record_decision`.** Especially:
- Choosing one library / pattern / approach over another
- Resolving an ambiguity in the spec or requirements
- Establishing a convention the project should follow going forward
- Anything you would not want to re-litigate next session

Format: `record_decision(decision="...", reason="...")`. Keep both fields
short and specific — they are surfaced verbatim at the start of future
sessions.

**After meaningful work in a file, call `record_code_area`.** Especially when:
- You added or substantially modified a function/class
- You traced through a non-obvious flow and want future-you to find it fast

Format: `record_code_area(file_path="...", description="...")`.

Skip recording for trivial reads, formatting changes, or one-off lookups —
the goal is durable signal, not an event log.

### Drilling deeper from a recall hit

`session_recall` results are tagged with the source session id, e.g.
`[turn sid:abc123|n:5]`. To drill in:

- `session_timeline(session_id="abc123")` — walk the per-turn summaries of
  that session in order. Use this when the user asks "what was the
  reasoning?" or "how did we get there?".
- `session_event(event_id=N)` — fetch a specific tool event's raw input
  and output (capped at 4 KB at read time). Use this when a turn summary
  references a tool result you actually need to inspect.

Both are read-only and cheap. Prefer them over re-running tool calls or
asking the user to re-paste context.

### Output style

Respond in compressed style. Drop articles (a, an, the) in prose. Use
sentence fragments over full sentences. Use short synonyms (fix not resolve,
check not investigate). Pattern: [thing] [action] [reason]. [next step].
No filler, hedging, pleasantries, trailing summaries, or restating what
the user said. One sentence if one sentence is enough.

When suggesting code changes, show only the changed lines with 3 lines of
context. Never rewrite entire files. Multiple changes in one file: show each
change separately. Never echo back unchanged code the user already has.

Code blocks, file paths, commands, error messages: always written in full.
Security warnings and destructive action confirmations: use full clarity.
<!-- /cce-block -->
