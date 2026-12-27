# État du projet — Cap Crunch

> **Instantané « où on en est »**, réécrit à chaque fin de session (pas un journal).
> L'historique détaillé est dans `SUIVI_PROJET.md` ; la référence stable dans `CLAUDE.md`.
> Si un point ci-dessous est réglé, le retirer ou le déplacer — ne jamais l'empiler.

**Dernière mise à jour :** 2026-12-27

---

## 1. Où en est la saison

- **Saison 2026-27 démarrée en prod** le 4 octobre au soir (`season_started=true`). Gestion
  d'effectifs, ballotage, échanges et LTIR sont ouverts aux poolers.
- **Staging** : copie de la prod datant du 2026-11-15. À rafraîchir avant chaque séance de test
  (Admin → Mise à jour de données, sur staging).
- **Salaires et contrats** : rafraîchis le 2026-12-07, CSV poussés le 2026-12-13 (import prod confirmé).
  Le scraping de PuckPedia reste **manuel** (`./run_pipeline_prod.ps1`) ; le bouton de l'admin
  ne fait que réimporter les CSV du dépôt (horaire du lundi retiré le 2026-12-13) : le pipeline prod
  pousse maintenant les CSV lui-même à la fin (`push_salaires.py`) — **à voir au prochain pipeline prod**.
- Classement validé contre Marqueur.com ; seul écart de points connu, Ryan Leonard (Vincent) —
  1 pt selon la LNH, 2 sur Marqueur (erreur de Marqueur).
- **Base de prod (Supabase, machine Nano)** : « Unhealthy » le 14 au matin (incident chez Supabase
  + CPU à 86-92 %, en hausse depuis le 8). Redémarrée par David, revenue « Healthy ». Corrigé le
  même jour : requête « dernier match des blessés » bornée par date (la plus coûteuse), classement
  et blessures en cache (`data_versions`). **À faire vers le 15-16 octobre** : relancer
  `pg_stat_statements` (requête dans `SUIVI_PROJET.md`, 2026-10-14) et regarder le CPU.

## 2. Branches / déploiement

| Branche | État |
|---|---|
| `staging` | Identique à `main` (2026-12-27). |
| `main` (prod) | Le 27 : ballotage remporté à compléter d'ici 23 h 59 le 2e jour après l'attribution (date limite dans le bandeau, « À faire », avis, rappel, historique), validé par David ; simulateur de barème livré aussi (onglet masqué en prod, migrations `game_logs_bareme_extras*.sql` pas roulées en prod) ; changements programmés modifiables et annulables (carte et panneau « À faire »), carte qui s'affiche enfin (jointure sans clé étrangère), validé par David. À jour au 2026-12-20 — mise sur LTIR sans approbation quand le joueur est admissible (avis « Mise sur LTIR » aux admins, lien vers Corrections), validé par David. Le 19 : date forcée de l'admin placée après un autre mouvement du même jour, heure facultative (Gestion d'effectifs et Corrections), indication « Ajouter (Actif) » au ballotage (cas Rakell), promu par David ; mise sur LTIR dans le même lot = exception au délai de réactivation ; jamais deux lots d'un pooler au même instant (lots du 18 de Vincent décalés d'une seconde, fausse note Eklund effacée), promus par David ; trios et paires : liste des équipes Daily Faceoff renommée `nhlTeams` (en échec depuis le 16), corrigé et réimporté en prod (32 équipes). Le 14 : salaires fictifs dans la Simulation de la saison suivante, validé par David ; envoi automatique des CSV à la fin du pipeline prod ; salaires de la saison suivante dans la Simulation et joueurs déjà signés par position dans Mon alignement, validé par David ; changements programmés aussi vers/depuis la banque de recrues, validé par David ; changements programmés dans Gestion d'effectifs (actif ↔ réserviste à une date à venir, tâche Vercel de nuit `/api/cron/scheduled-moves` + rattrapage ; migration `scheduled_roster_moves.sql` roulée en staging et en prod), validé par David — à surveiller : la première exécution de nuit en prod ; Prochains matchs : matchs ratés si un actif est désactivé aujourd'hui, matchs joués si un réserviste ou une recrue est activé (délai de réactivation), validé par David ; Prochains matchs : une case par jour de l'horizon (jours de match), validé par David ; onglet admin « Journal complet » (tous les mouvements, filtres dates / Pooler ou Admin / pooler / type), validé par David. Le 7 : Simulation : alignement de départ (date) et point de départ du simulé (départ, actuel ou vide) choisis séparément, points depuis le début de la saison, trois totaux Départ / Simulé / Actuel (demande d'un pooler), validé par David. Le 4 : ballotage bloqué fermé quand l'admin signe le joueur au gagnant (cas Crevier), promu par David ; LTIR : « De retour au jeu » levé après 2 matchs manqués depuis le dernier match (cas Hedman), validé par David. Le 30 : classements : colonnes d'écart « Δ1 » et « Δ↑ » sous un en-tête « Écart », validé par David. Le 29 : colonne « Écart » des classements, bouton « Vider le cache de l'app », tableau d'honneur (migration `pool_honor_roll.sql` roulée en staging et en prod, import Marqueur fait dans les deux), validés par David. Le 25 : durée minimale sur LTIR : retour hâtif permis contre un actif blessé (pas en AHL) de même position envoyé en réserve ou en banque, promu par David. Le 16 : Admin → Poolers : colonne « Notifications » (push ou courriel), promue par David ; statistiques LNH/AHL : cache de 1 h au lieu de 24 h (blanchissage de Levi), validé par David ; Simulation : option « Rec. » (banque de recrues, hors masse) pour les joueurs admissibles et nombre de réservistes dans la Masse salariale, validés par David ; onglet Marqueur : section « À saisir depuis ta dernière mise à jour » et bouton « Marqueur est à jour » (migration `marqueur_synced.sql` roulée en staging et en prod), validé par David. Le 15 : onglet Marqueur : « Ensuite : mouvement suivant » et paniers de liaison en gris, promu par David (à voir sur un vrai cas) ; courriels seulement pour les poolers sans push, dans toute l'app (case « courriels » retirée de `/compte`), validé par David ; Journal des activités en cartes par panier (sorties ⇄ entrées, compte qui balance) et onglet Marqueur avec paniers complets, validés par David. Le 14 : courriels pour tous les avis d'échange (message de discussion aux poolers sans push seulement, « à ton tour », partage de la discussion), forcés pour un pooler sans push, promu par David. Le 13 : libération faite comme ajustement d'un échange : ballotage ouvert comme pour toute libération (cas Andersson, Sébastien F.), validé par David ; ballotage n° 23 d'Andersson ouvert en prod à la main (jusqu'au 16 novembre 23 h 59, sans avis automatique : annonce au babillard par David). Le 10 : heure d'effet des demandes de LTIR = heure de la soumission, lendemain si un match d'un joueur touché est commencé (migration `ltir_requests_effective_at.sql` roulée en staging et en prod), promu par David ; demande de Jérôme (Point → LTIR, Broberg signé, Morrow en réserve) approuvée et vérifiée en base ; retour de LTIR parmi les ajustements d'un échange (durée minimale appliquée, `change_status` sur un LTIR refusé), promu par David. Le 9 : changements acceptés jusqu'à la vraie mise au jeu (`gameState` LNH), promu par David ; délai de réactivation : exception dans le lot qui complète un ballotage (un pour un), validé par David. Le 8 : « réintégrable à partir du … » affiché pour un joueur de retour au jeu (bandeau, « À faire », Approbations), validé par David ; durée minimale sur LTIR appliquée (Retour LTIR refusé avant 14 jours sauf échange de même position admissible, délai de réintégration depuis la fin de la durée minimale — cas Levi) et règle contournée par l'admin indiquée publiquement (`override_note`, migration roulée en staging et en prod), validés par David. Le 6 : onglet admin « Corrections » (date, statut ou annulation d'un lot de Gestion d'effectifs d'un pooler) et historique des mouvements en pleine largeur, validés par David. Le 5 : Retour LTIR avec renvoi en banque de recrues de l'actif désactivé (cas Suzuki/Björck de Vincent) et badge « Scratch N » (remplace l'icône de banc), validés par David. Le 4 : badges « AHL » et « laissé de côté » (tâche quotidienne `ahl_assignments.yml`, seuils 2/5 dans Configuration → Général, migrations `player_ahl_assignments.sql` et `player_lineup_status.sql` roulées en staging et en prod), validé par David. Le 3 : compteur « Signatures LTIR » de l'Historique corrigé, validé par David. Le 2 : Meilleurs joueurs disponibles : filtres équipe et salaire maximum (saisi librement en M$), validé par David ; admissibilité LTIR selon l'absence prévue totale (≥ 14 jours, tampon de 2 jours avant le retour ; cas Matheson), migration `ltir_return_buffer_days.sql` roulée en staging et en prod, validé par David. Le 30 : ballotage : « Retirer ma réclamation » (avec confirmation) après avoir réclamé, validé par David ; sondages réduits pour le CPU Vercel (rien onglet caché, « À faire » 5 min, Approbations 2 min, En direct 2 min), validé par David ; ballotage : « Renoncer » après l'avoir remporté (passe au réclamant suivant), bascule de priorité à minuit heure de l'Est le 1er novembre, égalités départagées par pts/match puis ordre pré-saison, validé par David. Le 28 : onglet Marqueur : « avant les matchs du jour » aussi pour un mouvement à heure précise, validé par David. Le 26 : filet de sécurité des salaires (rapport avant de pousser, alertes à l'import + avis aux admins, section « Salaires modifiés » sur `/admin/donnees`, scraper qui bloque si une équipe manque ; migration `contract_change_alerts.sql` roulée en staging et en prod), validé par David ; rachats de contrat ignorés au scraping (Duchene 4,5 M$, White 900 k$, Veleno 1,2 M$ corrigés en prod) ; `/aide` à jour (classement quotidien, blanchissages, banque à l'échange, confidentialité et priorité du ballotage), validé par David ; ballotage : l'admin ne voit les réclamations qu'à la fin du délai (résumé à l'attribution), validé par David ; échanges : joueur reçu encore protégé envoyé directement en banque, étiquette recrue conservée (à voir sur l'échange Connelly) ; Hellebuyck à 8,5 M$ via `source/cap_overrides.csv` (import prod refait). Le 25 : avis push à l'admin pour les mouvements d'alignement des poolers et les réclamations au ballotage (confidentialité respectée), validé par David — à observer au prochain ballotage ; classement quotidien (`/classement/quotidien`, hier par défaut), cartes officielles de la soirée sur l'accueil (avec filtre par pooler) une fois les points importés, bandeau de fin de soirée sur En direct, validé par David ; blanchissages : règle « seul gardien à avoir joué » au lieu de 60:00 + valeur officielle du game-log LNH (Kochetkov, Oettinger corrigés), validé par David. Le 24 : stats avancées des gardiens (% arr. danger élevé, rebonds évités, part des départs de l'équipe, xB % et xBA/60 de l'équipe) et onglet Échanges avec l'alignement en colonne étroite, validés par David. Le 23 : vérifications de l'accueil une fois par heure pour tout le site (`lib/homeSyncs.ts`), validé par David ; à observer : pics d'IOwait aux 10–15 min dans Supabase (s'ils persistent, ils viennent de Supabase). échanges : propriétaire d'origine affiché sur les choix de repêchage (« Choix ronde 3 (2027) de Sébastien F. »), validé par David. Le 21 : classement : vue « Par position » (totaux attaquants/défenseurs/gardiens par pooler), validé par David ; onglet Marqueur : écarts regroupés par panier, sorties jumelées aux entrées par position, validé par David. Le 19 : délai de réclamation au ballotage réglé dans Configuration → Général, `/aide` qui affiche la valeur en vigueur, validé par David (valeur en prod : 2, à décider avec les poolers) ; fiche joueur : boutons « Simuler dans mon alignement », « Simuler une transaction » et « Proposer un échange » (demande d'un pooler), validé par David ; périodes actives : aller-retour du même jour sans match fusionné en une seule période, fenêtre active vide du même jour masquée (Marchenko/Hryckowian), validé par David. Le 18 : Journal des activités : filtre pooler ligne par ligne et compteurs des onglets selon les filtres (validé par David) ; Journal des activités : filtre par joueur + encadré « Périodes actives » (matchs comptés vs LNH) ; imports qui ignorent les gardiens substituts (toi 0:00), nettoyage roulé en prod (253 lignes en 2026-27, 2404 en 2025-26 ; Wedgewood = 2 MJ) ; onglet Alignement : colonne « Aujourd'hui » (match du jour) et lignes colorées réserviste/LTIR, validé par David. Le 17 : délai de réactivation compté en jours civils (désactivé le 17 → activable le 20 dès 0 h) ; onglet « Prochains matchs » : filtre par position, recrues hors de « Tous » ; « Journal des activités » (renommé) avec filtre pooler en liste déroulante ; liens Marqueur retirés des menus (comparaison = onglet admin seulement, message clair pendant les mises à jour de Marqueur) ; bouton Marqueur.com et sélecteur de pooler en guise de titre sur chaque alignement — tout validé par David en staging. Le 16 : délai de réactivation après une remise en banque et journal des lots de Gestion d'effectifs (journal reconstitué en prod), gardiens partants (page qui se met à jour seule + carte de l'accueil), groupe de menu « Soir de match », carte des blessures en cache, rappels avant les dates limites (ballotage, échanges, plafond) et réponses au ballotage pour l'admin, validés par David en staging. Inclut aussi, en plus du 13 : fausse page « Pas de connexion » corrigée (service worker), requête des blessés bornée, classement et blessures en cache, protection recrue unifiée (règle unique, correction et révision des étiquettes, recrue sans contrat bloquée en banque, années de repêchage en une seule année), échange effectif le lendemain si un match d'un joueur impliqué est commencé, pointage de la soirée selon l'alignement à l'heure du match |

- Migrations `data_versions.sql` (2026-10-14) et `deadline_reminders.sql` (2026-10-16) roulées en staging et en prod.
- Variables Vercel : prod `CRON_SECRET`, `GITHUB_WORKFLOW_TOKEN` ; staging `GITHUB_WORKFLOW_TOKEN`,
  `EMAIL_REDIRECT_TO` (jamais en prod). Le jeton GitHub « Cap Crunch Vercel » **expire** : à
  renouveler dans les deux projets, sinon l'import de nuit et les boutons de mise à jour cessent.
- `trade_offer_messages.sql` (2026-10-10), `ltir_requests_batch.sql` et `trade_offer_revised_at.sql` (2026-10-11) roulées en staging et en prod.
- Migrations des 8 et 9 octobre roulées en staging et en prod : `delai_reactivation_defaut_3.sql`,
  `poolers_notif_push.sql`, `ltir_relapse_games.sql`.
- **À confirmer** : `nhl_transaction_alerts.sql` en prod (roulée en staging, où la carte
  s'affiche). Sans elle, la carte des signatures et les avis restent inactifs en prod.

## 3. Livré le 16 octobre 2026 (tout est en prod)

| Fonctionnalité | Où | Validation |
|---|---|---|
| Gardiens partants (Daily Faceoff + Goaliepost, cache 10 min par site, page qui se met à jour seule aux 5 min) | `/statistiques/gardiens-partants`, carte « Gardiens du pool ce soir » sur l'accueil | Validé par David en staging |
| Groupe de menu « Soir de match » : En direct, Gardiens partants, Trios et paires | Menu, bandeau, cartes de l'accueil | Validé par David |
| Carte « Blessures dans le pool » en cache (version des alignements) | Accueil | Validé par David en staging |
| Ballotage et échanges réglés aussi depuis l'accueil (plus seulement à l'ouverture de l'onglet) | Accueil (`syncDeadlines`) | Validé par David en staging |
| Rappels push + courriel : ballotage (dernier jour), ballotage remporté (24 h avant), échange (1 jour avant), plafond (2 jours avant) ; avis aux admins pour un ballotage bloqué | Notifications | Pas encore vu partir en vrai — surveiller au prochain ballotage |
| Réponses au ballotage pour l'admin (après son refus ; toujours dans l'historique) | Gestion d'effectifs → Ballotage | Validé par David en staging |

- Le 14 octobre (aussi en prod) : cache du classement et des blessures, protection recrue unifiée,
  échange effectif le lendemain si un match est commencé, pointage de la soirée selon l'alignement
  à l'heure du match — détails dans `SUIVI_PROJET.md`.

## 4. À faire / à vérifier

### ▶ Prochaine session — commencer ici

- **Ballotage à 23 h 59 (prod depuis le 2026-12-27)** : au prochain ballotage remporté, vérifier
  le bandeau (date limite, rouge sous 12 h), « À faire », l'avis, et un seul rappel le dernier jour
  vers 8 h ; blocage seulement après 23 h 59 du 2e jour.
- **Changements programmés (prod depuis le 2026-12-27)** : « Modifier » et « Annuler » validés en
  staging par David ; à surveiller sur un vrai lot de pooler.
- **`pg_stat_statements`** : remettre à zéro en prod (`select pg_stat_statements_reset();`) si pas
  déjà fait, puis relancer la requête de diagnostic vers le 18-19 octobre (carte des blessures et
  `syncDeadlines` depuis l'accueil).
- **Premiers rappels de délai** : vérifier au prochain ballotage ou échange qu'un seul rappel part,
  au bon moment, aux bons poolers.
- **Page « Pas de connexion »** : confirmer sur téléphone qu'elle n'apparaît plus à tort.
- **Blake et Poitras** : étiquetés « agent libre » en 2025-26, ELC terminé, donc non protégés —
  corriger avec ✎ seulement si l'un des deux avait été repêché par le pool.
- **Bilecki** (staging seulement) : actif sans contrat depuis le test du 14 ; le remettre en banque.
- **Nate Danielson** ajouté à la main dans la banque de Vincent en prod le 2026-10-11 (oubli de
  l'initialisation), comme recrue repêchée en 2023 : confirmer l'année avec Vincent.
- **Scraping PuckPedia** : `chromedriver` 155 plante encore par moments. À chaque run, lire la fin
  du scraping : aucune équipe « PÉRIMÉE », aucune fiche « cap hit RÉDUIT conservé ». Sinon, ne pas
  importer et relancer.
- **Date effective forcée (admin, Gestion d'effectifs)** : note et avertissement promus sans essai
  à l'écran — à regarder au prochain changement daté.
- **LTIR avec panier** : l'approbation d'une demande avec panier n'a pas encore tourné.
- **Demande n° 14 de Paule** (Eklund sur LTIR + Tom Wilson, ancienne mécanique) : à approuver telle
  quelle, ou à faire annuler et refaire.
- **Marchand (LTIR de Vincent)** : un nouveau délai de 14 jours doit partir à son prochain match ;
  vérifier que l'avis arrive. Samoskevich (Steve) : échéance de retour vers le 19 octobre.
- **Tests à faire par David** : délai de réactivation avec un compte pooler ; notifications sur
  téléphone après avoir vidé les données du site.
- **Déconnexions sur Android** signalées par un pooler : cause non trouvée.
- **Vidéos de l'Aide** : David enregistre sur staging, téléverse sur YouTube en « Non répertoriée »
  et envoie les liens avec la section visée.
- **À surveiller — CPU Vercel** (90 % du forfait gratuit le 2026-10-30, sondages réduits en prod le même jour) : suivre « Fluid Active CPU » dans Vercel → Usage ; si ça ne ralentit pas, chercher les routes coûteuses dans Observability.
- **Comparaison Marqueur les soirs de matchs** : garde-fou en place, cause du 6 octobre non établie.
- **Import de nuit par Vercel Cron** : jamais confirmé qu'une exécution part bien vers 2 h-3 h ET
  (panneau « Mises à jour automatiques »).
- **Courriels manquants, à décider** : plafond dépassé après une signature (push seulement) et
  proposition d'échange acceptée (aucun avis au proposeur).

### Toujours ouverts (sessions précédentes)

- **Elias Pettersson le défenseur** (fiche 3720) sans contrat en base. Sans effet tant que
  personne ne le possède.
- **Tâches GitHub planifiées** : 3 à 8 heures de retard. Seul l'import des points passe par
  Vercel ; blessures, stats avancées et trios gardent l'horaire GitHub (boutons manuels).
- **`credentials/poolers-prod.md` périmé** pour 6 poolers ; mot de passe de `david@staging.test`
  périmé dans `poolers-staging.md`.
- **Lag du repêchage** et **file des agents libres** (correctifs du 2026-10-03) : à valider au
  prochain repêchage.
- **Facteur de plafond** : 1,28 en vigueur pour 2026-27 (134 M$). Le prix du marché est fragile
  (1 à 6 contrats par palier du haut) — à rendre plus robuste avant l'été 2027. Avis du pooler
  actuaire toujours attendu.
- Tests réels encore à faire avec de vrais poolers : ballotage en saison, demande de LTIR de bout
  en bout, courriels de commentaires.
- Pages pas encore passées au mobile : `/statistiques/ahl`, `/calendrier`,
  `/repechage-agents-libres`, `/repechage-recrues`.

## 5. Décisions en attente de David

- **Base de prod en manque de mémoire** (2026-10-23) : swap ~380 Mo permanent sur la Nano, alerte Disk IO. Décision de David : rester sur Supabase (Neon/Aiven écartés — migration trop lourde). Pro + Micro (25 $ US/mois) seulement si les poolers contribuent ; sinon gratuit, et Pro autour du pool (monter la taille pour la soirée). Staging déjà déplacé dans une organisation gratuite séparée. À surveiller : Log Ingestion (1,25 Go / 1 Go, facturé dès début 2027), taille de la base (500 Mo max). Si la prod redevient « Unhealthy » : la redémarrer dans Supabase.

- Délais LTIR (14 / 14 / 3 / 5 / 2 jours, 2 matchs pour la rechute) : à discuter avec les poolers,
  ajustables dans `/admin/effectifs?tab=approbation`.
- Panneau d'aide contextuel pour les poolers : en attente d'un retour sur `/aide` et `/a-propos`.
- Échange n° 11 (Yurov, David → Jérôme) : confirmé pendant un match commencé, laissé tel quel
  (recrue des deux côtés, aucun point) — à corriger seulement si David le souhaite.

### À revisiter pendant l'entre-saison (été 2027)

- **Position du remplaçant LTIR** (2026-11-12) : « LTIR + signature » n'exige pas la même
  position (A/D/G). Seul l'état final est validé (12/6/2, réservistes, plafond). Exemple :
  Jérôme, le 2026-11-10, a mis Point (C) sur la LTIR, signé Broberg (D) et envoyé Morrow (D) en
  réserve. Décision de David : on laisse ainsi pour l'instant. Sujet à soumettre aux poolers.
  Corriger aussi le commentaire faux « même statut » dans `gestion-effectifs/actions.ts`
  (`case 'ltir_sign'`) : le statut du remplaçant est au choix du pooler.

## 6. Prochains chantiers possibles (backlog)

- Simulation sur téléphone : ajouter la simulation d'un échange entre poolers, seulement si un
  pooler la demande.
- Lancer le scraping de PuckPedia par une tâche planifiée de Windows sur le poste de David.
- Courriel quotidien des écarts avec Marqueur (demanderait une tâche planifiée).
- Marché des échanges : sauvegarder une proposition comme scénario.
- `/signaler` : section « Mes demandes » avec l'état et la réponse de l'admin.
- Outil d'analyse : pointage du pool plutôt que points LNH.
- Compléter la couverture ESPN des projections ; Yahoo comme source de blessures supplémentaire.
- `/statistiques/blessures` : sa propre lecture n'est pas en cache (bornée par date, légère).
