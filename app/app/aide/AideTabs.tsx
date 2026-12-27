'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import type { LtirSettings } from '@/lib/ltirEligibility'
import LtirRulesContent, { LtirMinDaysContext, LtirSettingsContext } from './LtirRulesContent'
import CapFactorContent, { CapFactorContext, type CapFactorInfo } from './CapFactorContent'
import SigningLimitsContent, { SigningLimitsContext, type SigningLimits } from './SigningLimitsContent'
import ClearCacheButton from '@/components/ClearCacheButton'
import WaiverDeadlineText, { WaiverDaysContext } from './WaiverDeadlineText'

type TabId = 'installation' | 'guide' | 'reglements'

interface Section {
  id: string
  tab: TabId
  title: string
  keywords: string
  /** Lien direct vers la page correspondante, affiché juste sous le titre. */
  href?: string
  /** Chemin d'une capture d'écran (`/guide/xxx.png`, servie depuis `app/public/guide/`). */
  screenshot?: string
  /** Lien YouTube d'une courte vidéo de démonstration (visibilité « Non répertoriée »). */
  video?: string
  content: React.ReactNode
}

/** Identifiant d'une vidéo YouTube à partir de son lien (youtu.be/…, watch?v=…, /embed/…, /shorts/…). */
function youtubeId(url: string): string | null {
  return url.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([\w-]{11})/)?.[1] ?? null
}

function SectionCard({ s, badge }: { s: Section; badge?: string }) {
  return (
    <div className="bg-white rounded-lg shadow p-5">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        {badge && <span className="text-xs bg-gray-100 text-gray-500 rounded px-2 py-0.5 font-medium">{badge}</span>}
        <h3 className="font-semibold text-gray-800">{s.title}</h3>
      </div>
      {s.href && (
        <Link
          href={s.href}
          className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700 hover:underline font-medium mb-3"
        >
          Ouvrir cette page <span aria-hidden>→</span>
        </Link>
      )}
      {s.content}
      {s.video && youtubeId(s.video) && (
        <div className="mt-4">
          <div className="aspect-video border border-gray-200 rounded-lg overflow-hidden shadow-sm bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${youtubeId(s.video)}`}
              title={`Vidéo : ${s.title}`}
              loading="lazy"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              className="w-full h-full"
            />
          </div>
          <p className="text-xs text-gray-400 italic mt-1.5">
            Vidéo à titre indicatif — l&apos;écran peut avoir changé depuis l&apos;enregistrement.
          </p>
        </div>
      )}
      {s.screenshot && (
        <div className="mt-4">
          <div className="border border-gray-200 rounded-lg overflow-hidden shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.screenshot} alt={s.title} className="w-full block" />
          </div>
          <p className="text-xs text-gray-400 italic mt-1.5">
            Capture d&apos;écran à titre indicatif — les joueurs, alignements et données affichés peuvent ne plus être d&apos;actualité.
          </p>
        </div>
      )}
    </div>
  )
}

const SECTIONS: Section[] = [
  // ── INSTALLATION ──────────────────────────────────────────────────────────
  {
    id: 'install-desktop',
    tab: 'installation',
    title: 'Ordinateur (Chrome / Edge)',
    keywords: 'ordinateur desktop chrome edge installer bouton icone navigateur',
    content: (
      <div>
        <p className="text-xs text-gray-500 mb-3">Chrome ou Edge</p>
        <ol className="text-sm text-gray-700 space-y-1.5 list-decimal list-inside">
          <li>Ouvre le site dans Chrome ou Edge</li>
          <li>Clique sur le bouton <strong>Installer</strong> dans la barre de navigation du site</li>
          <li>Confirme l&apos;installation dans la fenêtre qui s&apos;ouvre</li>
        </ol>
        <p className="text-xs text-gray-400 mt-3">
          Si le bouton n&apos;apparaît pas, cherche l&apos;icône d&apos;installation (⊕) à droite de la barre d&apos;adresse du navigateur.
        </p>
      </div>
    ),
  },
  {
    id: 'install-iphone',
    tab: 'installation',
    title: 'iPhone / iPad (Safari)',
    keywords: 'iphone ipad ios safari partager ecran accueil ajouter apple mobile',
    content: (
      <div>
        <p className="text-xs text-gray-500 mb-3">Safari uniquement</p>
        <ol className="text-sm text-gray-700 space-y-1.5 list-decimal list-inside">
          <li>Ouvre le site dans <strong>Safari</strong></li>
          <li>Appuie sur le bouton Partager <strong>⬆</strong> en bas de l&apos;écran</li>
          <li>Fais défiler et choisis <strong>« Sur l&apos;écran d&apos;accueil »</strong></li>
          <li>Confirme en appuyant sur <strong>Ajouter</strong></li>
        </ol>
        <p className="text-xs text-gray-400 mt-3">
          L&apos;icône apparaîtra sur ton écran d&apos;accueil comme une application normale.
        </p>
      </div>
    ),
  },
  {
    id: 'install-android',
    tab: 'installation',
    title: 'Android (Chrome)',
    keywords: 'android chrome menu ajouter ecran accueil mobile google',
    content: (
      <div>
        <p className="text-xs text-gray-500 mb-3">Chrome</p>
        <ol className="text-sm text-gray-700 space-y-1.5 list-decimal list-inside">
          <li>Ouvre le site dans <strong>Chrome</strong></li>
          <li>Une bannière d&apos;installation peut apparaître automatiquement</li>
          <li>Sinon, appuie sur le menu <strong>⋮</strong> en haut à droite</li>
          <li>Choisis <strong>« Ajouter à l&apos;écran d&apos;accueil »</strong></li>
        </ol>
        <p className="text-xs text-gray-400 mt-3">
          L&apos;application s&apos;ouvre ensuite sans la barre d&apos;adresse du navigateur.
        </p>
      </div>
    ),
  },
  {
    id: 'install-paysage',
    tab: 'installation',
    title: 'Téléphone : mode paysage',
    keywords: 'paysage portrait tourner telephone colonnes tableau mobile rotation bloque reinstaller',
    content: (
      <div>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• En portrait, les tableaux n&apos;affichent que les colonnes essentielles — le nom du joueur reste figé à gauche quand tu fais défiler.</li>
          <li>• <strong>Tourne ton téléphone en paysage</strong> pour voir toutes les colonnes (équipe, statistiques détaillées, contrats des saisons suivantes…).</li>
          <li>• Si l&apos;application installée refuse de passer en paysage, désinstalle-la puis réinstalle-la (voir ci-dessus) — une ancienne version bloquait le mode paysage.</li>
        </ul>
      </div>
    ),
  },

  {
    id: 'install-cache',
    tab: 'installation',
    title: 'L’app ne se met pas à jour',
    keywords: 'cache vider mise a jour ancienne version bloque rafraichir recharger probleme',
    content: (
      <div>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-3">
          <li>• Si l&apos;app n&apos;affiche pas les dernières nouveautés ou semble bloquée sur une ancienne version, clique sur le bouton ci-dessous.</li>
          <li>• Il vide le cache de l&apos;app sur cet appareil et recharge la page. Tu restes connecté et tes notifications restent actives.</li>
          <li>• Le même bouton se trouve aussi dans <strong>Mon compte</strong>.</li>
        </ul>
        <ClearCacheButton />
      </div>
    ),
  },

  // ── GUIDE D'UTILISATION ───────────────────────────────────────────────────
  {
    id: 'guide-equipe',
    tab: 'guide',
    title: 'Mon alignement',
    keywords: 'equipe alignement roster organisation actif reserviste recrue ltir picks repechage cap masse salariale pooler switcher',
    href: '/dashboard',
    screenshot: '/guide/mon-equipe.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède à ton alignement via <strong>Mon équipe → Mon alignement</strong> dans le menu.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• L&apos;onglet <strong>Organisation</strong> affiche ton alignement complet : actifs, réservistes, recrues et joueurs LTIR.</li>
          <li>• Ta <strong>masse salariale</strong> et le cap restant sont affichés en haut de page.</li>
          <li>• Tes <strong>choix de repêchage</strong> sont listés en bas, regroupés par saison.</li>
          <li>• Le <strong>sélecteur de pooler</strong> en haut te permet de consulter l&apos;alignement d&apos;un autre pooler.</li>
        </ul>
        <p className="text-xs text-gray-400 mt-3 italic">Pour modifier toi-même ton alignement (actif/réserviste, libération, recrues), voir <strong>Gestion d&apos;effectifs</strong> ci-dessous.</p>
      </div>
    ),
  },
  {
    id: 'guide-equipes',
    tab: 'guide',
    title: 'Tous les alignements',
    keywords: 'equipes poolers liste rang classement masse salariale alignement des autres signatures agents libres ltir limite',
    href: '/poolers',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Le pool → Tous les alignements</strong> — la liste des 8 poolers du pool.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Chaque ligne affiche le <strong>rang</strong> au classement et la <strong>masse salariale</strong> utilisée.</li>
          <li>• Chaque carte montre aussi les <strong>signatures de la saison</strong> : agents libres et remplaçants LTIR utilisés sur la limite permise, avec le nom des joueurs signés. Le compte passe en ambre à une signature de la limite et en rouge une fois la limite atteinte.</li>
          <li>• Clique sur un pooler pour ouvrir son alignement complet (même vue que <strong>Mon alignement</strong>, mais pour lui).</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-honneur',
    tab: 'guide',
    title: 'Tableau d\'honneur',
    keywords: 'tableau honneur historique titres champions podium saisons passees bilan positions finales',
    href: '/tableau-honneur',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Le pool → Tableau d&apos;honneur</strong>.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Le <strong>bilan</strong> compte, pour chaque pooler, les saisons jouées et le nombre de 1res à 5es places — trié par nombre de titres.</li>
          <li>• <strong>Saison par saison</strong> : le podium de chaque saison depuis 2011-12 (repris de Marqueur.com), puis le classement final complet, avec les points, à partir de 2026-27.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-effectifs',
    tab: 'guide',
    title: 'Gestion d\'effectifs',
    keywords: 'gestion effectifs self service actif reserviste liberer recrue banque promouvoir cap limite saison demarree programmer changement programme date modifier annuler',
    href: '/gestion-effectifs',
    screenshot: '/guide/gestion-effectifs.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède à ton outil de gestion via <strong>Mon équipe → Gestion d&apos;effectifs</strong>. C&apos;est ici que tu ajustes
          toi-même ton alignement une fois la <strong>saison démarrée</strong>{' '}par l&apos;administrateur.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Bascule un joueur <strong>actif ↔ réserviste</strong> selon tes besoins.</li>
          <li>• Un joueur que tu viens de désactiver (réserve, banque de recrues ou LTIR) ne peut pas redevenir actif avant la fin du <strong>délai de réactivation</strong> (affiché en haut de l&apos;outil). Exception : il peut revenir tout de suite pour <strong>remplacer un joueur actif blessé</strong> que tu désactives ou mets sur le LTIR dans le même lot, ou pour combler un poste laissé vacant par une mise sur le LTIR.</li>
          <li>• <strong>Changé d&apos;idée ?</strong> Un joueur envoyé en réserve ou remis en banque de recrues aujourd&apos;hui peut redevenir actif le jour même, sans attendre le délai, tant qu&apos;aucun match de son équipe n&apos;a commencé depuis. Ça ne vaut pas pour une mise sur le LTIR.</li>
          <li>• <strong>Heure du match</strong>{' '}: un changement compte pour le match du soir tant que la <strong>mise au jeu</strong>{' '}n&apos;est pas faite, même si l&apos;heure prévue est passée (un match prévu à 19 h qui commence à 19 h 15, par exemple). Si un match d&apos;un joueur touché est déjà commencé, tout le lot prend effet le lendemain.</li>
          <li>• <strong>Programmer un changement</strong>{' '}: choisis « Programmer pour le » et une date (de demain jusqu&apos;à quelques jours à l&apos;avance) pour changer le statut de joueurs ce jour-là, avant les matchs : actif, réserviste ou banque de recrues (une recrue encore protégée peut y retourner ; pour en sortir, elle doit avoir un contrat LNH). Les règles habituelles (12/6/2, plafond, délai de réactivation à cette date) sont vérifiées en programmant, puis de nouveau le jour venu : si ton alignement a changé entre-temps et que le changement n&apos;est plus conforme, rien n&apos;est appliqué et tu reçois un avis. Jusqu&apos;à la veille, tu peux le <strong>modifier</strong> (bouton « Modifier » de la carte « Changements programmés » : ses changements reviennent dans le panier, ajoute ou retire des joueurs, change la date au besoin, puis « Enregistrer la modification ») ou l&apos;<strong>annuler</strong> (bouton « Annuler », aussi offert dans le panneau « À faire »). Un mouvement immédiat qui touche un de ces joueurs l&apos;annule. Un seul changement programmé par date.</li>
          <li>• <strong>Libère</strong> un joueur pour le retirer de ton alignement.</li>
          <li>• <strong>Active ou remets en banque</strong> une recrue encore protégée, à tout moment.</li>
          <li>• Tes changements doivent respecter les limites du pool (voir Règlements) : maximum 12 attaquants / 6 défenseurs / 2 gardiens actifs, minimum 2 réservistes, et ta masse salariale sous le cap.</li>
          <li>• Libérer un joueur en cours de saison le met automatiquement au <strong>ballotage</strong> (onglet Ballotage, voir plus bas) — les autres poolers ont un délai pour le réclamer.</li>
        </ul>
        <p className="text-xs text-gray-400 mt-3 italic">Avant le début officiel de la saison, ces mêmes ajustements se font plutôt depuis <strong>Signatures des agents libres</strong> (Repêchage annuel des poolers, voir plus bas).</p>
      </div>
    ),
  },
  {
    id: 'guide-ballotage',
    tab: 'guide',
    title: 'Ballotage',
    keywords: 'ballotage reclamer liberer joueur delai priorite classement onglet gestion effectifs',
    href: '/gestion-effectifs?tab=ballotage',
    screenshot: '/guide/ballotage.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Onglet <strong>Ballotage</strong>{' '}de Gestion d&apos;effectifs — quand un joueur est libéré
          en cours de saison, il y apparaît et devient réclamable par n&apos;importe quel autre pooler
          pendant un délai limité.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Clique <strong>Réclamer</strong> pour signaler ton intérêt — tu peux réclamer plusieurs joueurs en même temps. <strong>Refuser</strong> est optionnel, mais si tous les poolers plus prioritaires que toi refusent, tu es averti que tu vas l&apos;obtenir sans attendre la fin du délai. Tu as changé d&apos;idée après avoir réclamé ? Clique <strong>Retirer ma réclamation</strong> tant que le délai court — c&apos;est définitif, tu ne pourras plus réclamer ce joueur.</li>
          <li>• Si plusieurs poolers réclament le même joueur, celui avec la <strong>priorité la plus haute</strong> (pire classé au moment de la libération ; avant le 1ᵉʳ novembre, l&apos;ordre du repêchage des agents libres) le remporte. Personne ne voit qui a réclamé avant la fin du délai.</li>
          <li>• Si personne ne réclame avant la fin du délai, le joueur redevient simplement un agent libre normal.</li>
          <li>• Une fois gagné, tu es averti par notification et par courriel, et un bandeau apparaît dans l&apos;onglet <strong>Mouvements</strong> pour l&apos;ajouter toi-même à ton alignement (actif ou réserviste, au choix) — ajuste au besoin (libération) pour rester conforme. Tu as jusqu&apos;à <strong>23 h 59 le deuxième jour</strong> après l&apos;attribution (ex. : gagné lundi, à compléter d&apos;ici mercredi 23 h 59) ; la date limite exacte est écrite dans le bandeau.</li>
          <li>• Tu as changé d&apos;idée ? Clique <strong>Renoncer</strong> dans ce bandeau (dans les 48 h) : le joueur va au prochain pooler qui l&apos;a réclamé, ou redevient agent libre si personne d&apos;autre ne l&apos;a réclamé.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-echanges',
    tab: 'guide',
    title: 'Échanges entre poolers',
    keywords: 'echange transaction proposer accepter refuser approbation admin delai confirmer',
    href: '/gestion-effectifs?tab=echanges',
    screenshot: '/guide/echanges.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Onglet <strong>Échanges</strong>{' '}de Gestion d&apos;effectifs — propose un échange de joueurs
          (actif, réserviste ou recrue) et/ou de choix de repêchage à un autre pooler.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Tu peux joindre un <strong>court message</strong> à ta proposition.</li>
          <li>• Le pooler visé peut <strong>accepter</strong>, <strong>refuser</strong> ou faire une <strong>contre-offre</strong> : elle remplace l&apos;offre actuelle, et c&apos;est alors à toi de répondre. Tant qu&apos;il n&apos;a pas répondu, tu peux <strong>modifier</strong> ta proposition ou la retirer. Si l&apos;offre change pendant qu&apos;il la lit, il doit relire la nouvelle version avant de l&apos;accepter.</li>
          <li>• Chaque échange a sa <strong>discussion</strong>, visible seulement par vous deux. Elle se ferme quand l&apos;échange est réglé et est supprimée 7 jours plus tard. L&apos;admin ne peut la lire que si vous acceptez <strong>tous les deux</strong> de la lui montrer, par exemple pour régler un désaccord.</li>
          <li>• Une fois l&apos;échange accepté, la contre-offre n&apos;est plus possible, mais l&apos;un ou l&apos;autre peut l&apos;<strong>abandonner</strong> tant qu&apos;il n&apos;est pas exécuté.</li>
          <li>• Si accepté, l&apos;<strong>admin doit approuver</strong> l&apos;échange avant que quoi que ce soit ne bouge.</li>
          <li>• Une fois approuvé, tu as un délai pour <strong>confirmer</strong> que le résultat entre dans ta masse salariale et ta composition (12/6/2 + réservistes) — si ça ne rentre pas encore, une section dédiée directement dans cet onglet te permet d&apos;ajuster au passage (libérer, changer actif/réserviste, activer ou remettre en banque une recrue, ramener un joueur de la LTIR une fois sa durée minimale écoulée), pas besoin d&apos;aller dans Mouvements séparément.</li>
          <li>• Un joueur reçu qui est <strong>encore protégé</strong>{' '}(recrue repêchée par le pool depuis moins de 5 saisons, ou sous ELC) peut arriver directement dans ta <strong>banque de recrues</strong>{' '}: choisis « Banque de recrues » à la confirmation. Il ne compte alors ni dans ta masse salariale ni dans ta composition.</li>
          <li>• Un joueur <strong>sur le LTIR</strong> peut aussi être échangé. Chez le pooler qui le reçoit, il arrive comme <strong>actif ou réserviste</strong> (choix à la confirmation) et son salaire compte dans la masse salariale. S&apos;il est encore blessé, c&apos;est au nouveau propriétaire de faire sa propre demande de LTIR.</li>
          <li>• L&apos;échange s&apos;exécute seulement une fois que <strong>les deux poolers</strong> ont confirmé. Si l&apos;un des deux ne confirme pas à temps, l&apos;échange est annulé pour les deux — personne ne perd rien, à refaire au besoin.</li>
          <li>• Il prend effet à la seconde confirmation, ou <strong>le lendemain</strong> si un match d&apos;un joueur impliqué est déjà commencé ce jour-là.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-a-faire',
    tab: 'guide',
    title: 'Bouton « À faire »',
    keywords: 'a faire notifications cloche rappel echange ballotage ltir retour plafond delai',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Dans la barre du haut, le bouton <strong>À faire</strong> affiche en rouge le nombre de choses qui attendent une action de ta part.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Clique dessus pour ouvrir la liste : joueur sur le LTIR de retour au jeu, ballotage remporté ou nouveau joueur au ballotage, échange à accepter ou à confirmer, plafond dépassé après une signature.</li>
          <li>• Chaque élément indique la date limite, s&apos;il y en a une, et mène directement à la page où agir.</li>
          <li>• Une demande de LTIR en attente d&apos;approbation y apparaît aussi, pour information.</li>
          <li>• La liste se met à jour toute seule : un élément disparaît dès que c&apos;est réglé.</li>
          <li>• Tu reçois aussi un rappel (notification et courriel) avant chaque date limite : le dernier jour pour réclamer ou refuser un joueur au ballotage, 24 h avant la fin du délai pour compléter un ballotage remporté, 1 jour avant la fin du délai pour confirmer un échange, 2 jours avant la date limite pour régler un plafond dépassé.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-meilleurs-disponibles',
    tab: 'guide',
    title: 'Meilleurs joueurs disponibles',
    keywords: 'meilleurs joueurs disponibles agents libres libres points pool pointage salaire par match équipe filtre',
    href: '/meilleurs-disponibles',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Menu <strong>Le pool</strong>{' '}→ <strong>Meilleurs joueurs disponibles</strong>{' '}— pour repérer les joueurs libres qui rapportent le plus.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Seuls les joueurs qui ne sont dans <strong>aucun alignement</strong> et qui ont un <strong>contrat pour la saison</strong> sont affichés, en trois sections : attaquants, défenseurs et gardiens.</li>
          <li>• Les points sont calculés avec le <strong>pointage du pool</strong> (buts, passes, victoires, défaites en prolongation et blanchissages).</li>
          <li>• <strong>Total de points</strong> ou <strong>Points par match</strong> : le classement par match exige un minimum de matchs joués, pour éviter qu&apos;un joueur à un seul bon match passe devant tout le monde.</li>
          <li>• Filtre par <strong>équipe</strong> ou par <strong>salaire maximum</strong> (tape le montant en millions, ex. 1,5 pour 1,5 M$ ou moins) pour voir qui entre dans ton espace sous le plafond. Les filtres s&apos;appliquent aux trois sections.</li>
          <li>• En début de saison, choisis la <strong>saison dernière</strong> pour avoir un meilleur portrait : la disponibilité et le salaire restent ceux d&apos;aujourd&apos;hui.</li>
          <li>• Clique sur un joueur pour ouvrir sa fiche et l&apos;ajouter à une de tes listes.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-marche-echanges',
    tab: 'guide',
    title: 'Marché des échanges',
    keywords: 'marche echanges offrir mettre sur le marche je cherche besoin offre notification expiration',
    href: '/marche-echanges',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Menu <strong>Le pool</strong>{' '}→ <strong>Marché des échanges</strong>{' '}— pour annoncer ce que tu es prêt à échanger ou ce que tu cherches.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• <strong>Mettre sur le marché</strong> : coche tes joueurs (actif, réserviste, recrue ou sur le LTIR) et tes choix de repêchage, ajoute une note au besoin et choisis jusqu&apos;à quand ils restent affichés.</li>
          <li>• <strong>Je cherche</strong> : publie un besoin sans viser un joueur précis (ex : un défenseur à moins de 3 M$).</li>
          <li>• Les autres poolers reçoivent une <strong>notification</strong>, et les derniers éléments s&apos;affichent sur l&apos;accueil.</li>
          <li>• <strong>Faire une offre</strong> ouvre l&apos;onglet Échanges avec le pooler déjà choisi et l&apos;élément déjà coché dans « Tu reçois » : il reste à choisir ce que tu donnes.</li>
          <li>• Un élément disparaît tout seul à sa date d&apos;expiration ou dès qu&apos;il change d&apos;alignement (échangé, libéré). Tu peux aussi le retirer toi-même.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-agents-libres',
    tab: 'guide',
    title: 'Signatures des agents libres (pré-saison)',
    keywords: 'repechage signatures agents libres presaison file attente tour signature admin bac a sable simulation liberer recrue pret alignement',
    href: '/repechage-agents-libres',
    screenshot: '/guide/agents-libres.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Repêchage annuel des poolers → Signatures des agents libres</strong>. C&apos;est l&apos;étape de préparation avant chaque
          nouvelle saison, où chaque pooler ajuste son alignement et où des agents libres sont signés à tour de rôle.
        </p>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Tableau de bord partagé</h4>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-4">
          <li>• Ta masse salariale, l&apos;alignement de n&apos;importe quel pooler (dépliable), et la file d&apos;attente indiquant à qui le tour.</li>
          <li>• Un fil <strong>Activité récente</strong> liste les signatures, libérations et changements de tous les poolers.</li>
        </ul>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Mon alignement</h4>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-4">
          <li>• Onglet <strong>Actuel</strong> : ajuste réellement ton alignement — actif ↔ réserviste, libération (quand la phase de libération est ouverte), activer/remettre en banque une recrue (toujours permis).</li>
          <li>• Onglet <strong>Simulation</strong> : simule l&apos;ajout d&apos;un agent libre ou d&apos;une recrue de ta banque pour voir l&apos;impact sur ta masse salariale <em>avant</em> de décider — rien n&apos;est enregistré tant que tu ne le soumets pas. Filtre par position, salaire maximum, équipe ou statut ELC pour trouver un joueur.</li>
          <li>• Une fois satisfait de ton alignement, clique <strong>Mon alignement est prêt</strong> — l&apos;administrateur en a besoin pour démarrer la saison.</li>
        </ul>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Signer un agent libre</h4>
        <p className="text-sm text-gray-700">
          Pendant ton tour, la signature d&apos;un agent libre repéré dans la simulation est effectuée par l&apos;administrateur en ton nom.
          Tu peux aussi <strong>passer ton tour</strong>{' '}si tu n&apos;as personne à signer.
        </p>
      </div>
    ),
  },
  {
    id: 'guide-simulation',
    tab: 'guide',
    title: 'Simulation',
    keywords: 'simulation bac a sable transaction echange test scenario sauvegarder ir ltir actif reserviste agent libre recrue toute la saison points debut de saison comparer date prochaine saison suivante salaires planifier fictif estimer multiplier',
    href: '/simulation',
    screenshot: '/guide/simulation.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Mon équipe → Simulation</strong> — teste des changements d&apos;alignement <strong>toute l&apos;année</strong>,
          pas seulement en pré-saison. Rien n&apos;est jamais appliqué pour de vrai : pour un vrai changement, utilise Gestion d&apos;effectifs.
        </p>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Onglet Mon alignement</h4>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-4">
          <li>• Retire un de tes joueurs, ajoute un agent libre (ou un joueur déjà possédé par un autre pooler, identifié en orange — pratique pour simuler une transaction) ou une recrue de ta banque.</li>
          <li>• Chaque joueur ajouté a un statut à choisir : <strong>Actif / Réserviste / IR</strong>.</li>
          <li>• <strong>Alignement de départ et alignement simulé</strong> : choisis la date de ton alignement de départ (par défaut, le début de la saison), puis le point de départ de ton alignement simulé : ton alignement de départ, ton alignement actuel ou un alignement vide.</li>
          <li>• <strong>Points depuis le début de la saison</strong> : chaque joueur affiche ses points de la saison (tous ses matchs, selon le pointage du pool). Trois totaux côte à côte : ton alignement de départ, ton alignement simulé et ton alignement actuel, avec l'écart de chacun par rapport à l'actuel — par exemple, ton alignement du début de saison gardé tel quel, comparé à ton alignement d'aujourd'hui. Tes points réels au classement sont rappelés en dessous. Les réservistes, les joueurs sur IR et la banque de recrues ne comptent pas.</li>
          <li>• <strong>Salaires de la saison</strong> : choisis la saison actuelle ou la suivante, en haut de la page, pour planifier. En saison suivante, les salaires sont ceux des contrats déjà signés et le plafond est le plafond projeté. Un joueur sans contrat compte 0 $ et porte la mention « à signer ». Un joueur sur IR y reste tant que tu ne changes pas son statut. Le choix vaut aussi pour l&apos;onglet Transaction et il est gardé dans tes scénarios.</li>
          <li>• <strong>Salaires à estimer</strong> : en saison suivante, donne un salaire fictif à un joueur sans contrat — 1x, 1,5x, 2x ou 3x son salaire actuel, ou un montant de ton choix en millions. Il compte dans ta masse simulée et s&apos;affiche en violet. Si le joueur signe, son vrai contrat remplace ton montant.</li>
          <li>• Un joueur encore protégé comme recrue (ou un agent libre sous contrat d&apos;entrée) a aussi l&apos;option <strong>Rec.</strong> : il retourne dans ta banque de recrues et sort de ta masse salariale.</li>
          <li>• <strong>Scénarios sauvegardés</strong> : donne un nom à ta simulation pour la retrouver plus tard — plusieurs scénarios peuvent être gardés en parallèle. Tes scénarios sont <strong>privés</strong> : personne d&apos;autre, administrateur compris, ne peut les voir.</li>
        </ul>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Onglet Transaction</h4>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Choisis un autre pooler pour voir les deux alignements côte à côte.</li>
          <li>• Utilise le bouton <strong>→</strong> pour envoyer un de tes joueurs chez l&apos;autre pooler (ou l&apos;inverse) et voir l&apos;impact sur les deux masses salariales en même temps.</li>
          <li>• Les mêmes outils que Mon alignement (agent libre, recrue de banque, statut Actif/Réserviste/IR) sont disponibles des deux côtés.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-listes',
    tab: 'guide',
    title: 'Mes listes',
    keywords: 'mes listes liste souhait cibles aide memoire bloc note agents libres recrues repechage soir du pool disponible deja pris privee',
    href: '/listes',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Mon équipe → Mes listes</strong>{' '}— un aide-mémoire des joueurs qui t&apos;intéressent,
          à préparer pendant la saison et à consulter le soir du pool.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Deux types de listes : <strong>Agents libres</strong> (tout joueur qui n&apos;est dans aucun alignement) et <strong>Recrues</strong> (joueurs du dernier repêchage LNH, à repêcher au pool).</li>
          <li>• Crée autant de listes nommées que tu veux, classe les joueurs par priorité (▲▼) et ajoute une courte note.</li>
          <li>• La recherche ne propose que des joueurs <strong>encore disponibles</strong>.</li>
          <li>• Un joueur pris par un pooler n&apos;est pas effacé : il passe dans <strong>Déjà pris</strong>, avec le nom du pooler. Le soir du pool, la liste se met à jour d&apos;elle-même.</li>
          <li>• Tes listes sont <strong>privées</strong> : personne d&apos;autre, administrateur compris, ne peut les voir.</li>
          <li>• Elles se retrouvent aussi dans Signatures des agents libres, Repêchage des recrues, Gestion d&apos;effectifs et Simulation (bouton <strong>Simuler</strong> pour tester l&apos;impact d&apos;un agent libre sur ta masse salariale).</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-fiche-joueur',
    tab: 'guide',
    title: 'Fiche d\'un joueur',
    keywords: 'fiche joueur recherche nom ajouter liste simuler simulation transaction proposer echange actions',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Ouvre la fiche de n&apos;importe quel joueur en cliquant son nom, ou avec le champ de recherche de la barre du haut.
          Elle montre à qui il appartient dans le pool, sa blessure, son contrat et ses stats.
        </p>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Boutons sous le propriétaire</h4>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• <strong>Ajouter à une liste</strong> : l&apos;ajoute à une de tes listes (voir Mes listes).</li>
          <li>• <strong>Simuler dans mon alignement</strong> (joueur disponible sous contrat) : ouvre la Simulation avec ce joueur déjà ajouté à ton alignement.</li>
          <li>• <strong>Simuler une transaction</strong> (joueur d&apos;un autre pooler) : ouvre l&apos;onglet Transaction de la Simulation avec ce pooler, le joueur déjà envoyé chez toi. Il te reste à choisir ce que tu donnes en retour.</li>
          <li>• <strong>Proposer un échange</strong> (joueur d&apos;un autre pooler) : ouvre l&apos;onglet Échanges de Gestion d&apos;effectifs avec ce pooler et ce joueur déjà choisis. Rien n&apos;est envoyé avant que tu soumettes ta proposition.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-classement',
    tab: 'guide',
    title: 'Classement',
    keywords: 'classement rang points buts passes victoires blanchissage gardien direct ce soir pointeurs mise a jour nuit quotidien veille soiree hebdomadaire mensuel semaine mois par position attaquants defenseurs gardiens',
    href: '/classement',
    screenshot: '/guide/classement.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède au classement via <strong>Le pool → Classement</strong>{' '}ou via la page d&apos;accueil.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Le tableau affiche le rang, les points totaux et le détail (buts, passes, victoires, défaites prol.).</li>
          <li>• Clique sur le nom d&apos;un pooler pour consulter son alignement complet.</li>
          <li>• <strong>Par position</strong>{' '}: le bouton « Par position », au-dessus du tableau, montre les points de chaque pooler séparés entre attaquants, défenseurs et gardiens, avec le total. Le meilleur de chaque colonne est en vert ; clique sur Attaquants, Défenseurs, Gardiens ou Total pour trier. Ton choix de vue est gardé pour ta prochaine visite.</li>
          <li>• <strong>Quand les points sont-ils mis à jour ?</strong>{' '}Les points officiels du classement sont mis à jour une fois par nuit, vers 2 h (heure de l&apos;Est), avec les matchs de la veille.</li>
          <li>• Les victoires, défaites en prolongation et blanchissages des gardiens sont ceux du <strong>relevé officiel de la LNH</strong>. Un gardien retiré quelques secondes pour un 6ᵉ attaquant garde son blanchissage.</li>
          <li>
            • <strong>En direct</strong>{' '}: pendant les matchs, la page d&apos;accueil affiche le classement de la soirée et les pointeurs de la LNH, mis à jour aux 2 minutes. Le détail par pooler est sur{' '}
            <Link href="/en-direct" className="text-blue-600 hover:underline font-medium">Soir de match → En direct</Link>.
            Le menu « Afficher » du tableau des pointeurs permet de ne voir que tes joueurs actifs, tes réservistes ou tes recrues (ou les actifs d&apos;un autre pooler){' '}: pratique le lendemain matin pour savoir qui t&apos;a donné tes points.
            Ce pointage est <strong>non officiel</strong>{' '}: seuls les joueurs actifs comptent, et les points officiels sont ceux de la nuit.
          </li>
          <li>• <strong>Le lendemain</strong>{' '}: une fois les points officiels importés, la page d&apos;accueil remplace le pointage en direct par le <strong>classement officiel de la soirée</strong>{' '}et les pointeurs du pool, avec le même menu « Afficher » pour voir les joueurs d&apos;un pooler.</li>
        </ul>
        <p className="text-sm text-gray-600 mt-3">
          Le sélecteur en haut de la page propose, en plus de la <strong>saison complète</strong> (par défaut), trois fenêtres bornées dans le temps avec les mêmes colonnes : le{' '}
          <Link href="/classement/quotidien" className="text-blue-600 hover:underline font-medium">classement quotidien</Link>{' '}
          (une soirée, hier par défaut ; le détail ne montre que les joueurs qui ont joué), le{' '}
          <Link href="/classement/hebdomadaire" className="text-blue-600 hover:underline font-medium">classement hebdomadaire</Link>{' '}
          (lundi à dimanche) et le{' '}
          <Link href="/classement/mensuel" className="text-blue-600 hover:underline font-medium">classement mensuel</Link>{' '}
          — chacun avec une navigation précédent/suivant pour parcourir les jours, semaines ou mois passés.
        </p>
      </div>
    ),
  },
  {
    id: 'guide-journal-transactions',
    tab: 'guide',
    title: 'Journal des activités',
    keywords: 'activites transactions echanges ajustements joueurs picks historique mouvements journal admin lecture seule',
    href: '/journal-transactions',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Consulte l&apos;historique de tous les mouvements via <strong>Le pool → Journal des activités</strong>.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Les activités sont classées par onglet : <strong>Échanges</strong>, <strong>Ballotage</strong>, <strong>Signatures</strong>, <strong>LTIR</strong> et <strong>Gestion</strong> (changements de statut, libérations, promotions de recrues).</li>
          <li>• La liste déroulante <strong>Tous les poolers</strong> affiche seulement les mouvements d&apos;un pooler.</li>
          <li>• C&apos;est un historique en <strong>lecture seule</strong> — tes propres mouvements et tes propositions d&apos;échange se font depuis Gestion d&apos;effectifs.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-notifications',
    tab: 'guide',
    title: 'Notifications',
    keywords: 'notifications push courriel email alerte avertissement alignement equipe eliminee admin compte appareil activer tester babillard',
    href: '/compte',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Tu es averti des événements importants dans l&apos;application (notifications push) ou, à défaut, par courriel.
        </p>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Notifications push</h4>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-4">
          <li>• S&apos;activent par appareil (bouton <strong>Activer les notifications sur cet appareil</strong>) — à refaire sur chaque appareil utilisé.</li>
          <li>• Ton choix est <strong>mémorisé sur ton compte</strong>. Si un appareil perd ses notifications (mise à jour, données du navigateur vidées), l&apos;app les rétablit toute seule ; quand le navigateur redemande la permission, un bandeau en haut de l&apos;écran te propose de les réactiver en un clic.</li>
          <li>• Un bouton <strong>Tester</strong> permet de vérifier que ça fonctionne sur l&apos;appareil courant.</li>
        </ul>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Notifications par courriel</h4>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-4">
          <li>• Si les notifications de l&apos;application ne sont activées sur <strong>aucun</strong> de tes appareils, tu reçois les mêmes alertes par courriel.</li>
          <li>• Dès qu&apos;un appareil a les notifications activées, tu les reçois seulement dans l&apos;application, sans courriel en double.</li>
          <li>• Bouton <strong>Tester le courriel</strong> (Mon compte) pour confirmer la réception.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-babillard',
    tab: 'guide',
    title: 'Babillard',
    keywords: 'babillard communication annonce admin commentaire notification ressources',
    href: '/babillard',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède au babillard via <strong>Communauté → Babillard</strong>.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• L&apos;administrateur y publie des communications pour l&apos;ensemble du pool.</li>
          <li>• Chaque communication peut être commentée par les poolers.</li>
          <li>• Tu es avisé de chaque nouvelle communication : par notification si tu l&apos;as activée sur un appareil, sinon par courriel.</li>
        </ul>
        <p className="text-xs text-gray-400 mt-3 italic">Distinct du babillard de la page Planification, propre au sondage de rencontre.</p>
      </div>
    ),
  },
  {
    id: 'guide-planification',
    tab: 'guide',
    title: 'Planification',
    keywords: 'planification sondage doodle rencontre disponibilites dates reunion vote babillard',
    href: '/planification',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Communauté → Planification</strong> — un sondage type Doodle pour trouver une date de rencontre du pool.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Indique tes <strong>disponibilités</strong> pour chacune des dates proposées par l&apos;administrateur.</li>
          <li>• Un résumé affiche la meilleure date selon les réponses de tous.</li>
          <li>• Un babillard propre au sondage permet d&apos;échanger sur l&apos;organisation de la rencontre.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-calendrier',
    tab: 'guide',
    title: 'Calendrier LNH',
    keywords: 'calendrier matchs semaine equipe vue mensuel analyse joueurs prochains jours schedule filtre',
    href: '/calendrier',
    screenshot: '/guide/calendrier.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède au calendrier via <strong>Calendrier LNH</strong> dans le menu.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5 mb-4">
          <li>• La page affiche les matchs d&apos;<strong>une journée</strong> : navigue avec les flèches, le bouton <strong>Aujourd&apos;hui</strong> ou le sélecteur de date.</li>
          <li>• Si tu es connecté, le nombre de matchs impliquant tes joueurs est indiqué pour la journée.</li>
        </ul>
        <h4 className="text-sm font-semibold text-gray-700 mb-1.5">Prochains matchs de tes joueurs</h4>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• L&apos;onglet <strong>Prochains matchs</strong> de Mon alignement (ou de l&apos;alignement de n&apos;importe quel pooler) affiche le nombre de matchs de chaque joueur dans les prochains jours (horizon réglable de 2 à 7 jours).</li>
          <li>• Sous le nom, une case par jour de l&apos;horizon (L, M, M, J, V, S, D) : bleue = un match ce jour-là, grise = pas de match. Tu vois ainsi si les matchs sont groupés au début ou étalés. Sur ordinateur, survole une case pour voir l&apos;adversaire et l&apos;heure.</li>
          <li>• Sous les cases, l&apos;effet d&apos;un changement fait maintenant, selon le délai de réactivation : pour un actif, combien de matchs il raterait si tu le désactivais aujourd&apos;hui (cases encadrées de rouge) et quand il redeviendrait activable ; pour un réserviste ou une recrue, combien de matchs il jouerait si tu l&apos;activais (cases barrées tant qu&apos;il n&apos;est pas encore activable). Si son équipe a déjà commencé à jouer aujourd&apos;hui, le changement compte à partir de demain. Les exceptions au délai (annulation le jour même, échange avec un blessé, ballotage) ne sont pas montrées : Gestion d&apos;effectifs les vérifie à la soumission.</li>
          <li>• Code couleur du nombre de matchs : <span className="text-green-600 font-medium">vert ≥ 5</span>, <span className="text-blue-600 font-medium">bleu ≥ 3</span>, gris foncé = 1 ou 2, gris pâle = aucun.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-statistiques',
    tab: 'guide',
    title: 'Statistiques LNH',
    keywords: 'statistiques stats lnh patineurs gardiens points victoires toggle saison series disponible recrue filtre',
    href: '/statistiques',
    screenshot: '/guide/statistiques-lnh.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède aux statistiques via <strong>Statistiques → LNH</strong>.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Consulte les stats des patineurs (triés par points) et des gardiens (triés par victoires).</li>
          <li>• Un <strong>point vert</strong> indique qu&apos;un joueur appartient déjà à un pooler dans la saison active.</li>
          <li>• Bascule entre <strong>Saison régulière</strong> et <strong>Séries</strong> avec le sélecteur en haut à droite.</li>
          <li>• Filtre par attaquants / défenseurs et fais une recherche par nom.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-ahl',
    tab: 'guide',
    title: 'Statistiques AHL',
    keywords: 'ahl statistiques ligue developpement prospects recrue banque disponible filtre',
    href: '/statistiques/ahl',
    screenshot: '/guide/statistiques-ahl.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Statistiques → AHL</strong> — les mêmes informations que pour la LNH, mais pour la ligue de développement.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Stats des patineurs et des gardiens AHL, avec la même pastille de disponibilité (vert = déjà pris) que Statistiques LNH.</li>
          <li>• Utile pour suivre tes prospects en banque de recrues avant leur arrivée dans la LNH.</li>
          <li>• Le badge <strong>R</strong> indique le statut recrue au sens de la ligue AHL — distinct de la protection recrue du pool (voir Règlements).</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-blessures',
    tab: 'guide',
    title: 'Blessures LNH',
    keywords: 'blessures injuries ir ltir cbs sports espn disponible dans le pool proprietaire admissible badge desaccord',
    href: '/statistiques/blessures',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Blessures</strong>{' '}dans le menu — la liste des joueurs actuellement
          blessés dans la LNH, mise à jour automatiquement une fois par jour (vers midi, heure de l&apos;Est).
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Type de blessure et statut (ex. « Expected to be out until at least Oct 2 »), en anglais tel que fourni par CBS Sports. Un statut qui commence par <strong>« IR. »</strong> signifie que l&apos;équipe LNH a placé le joueur sur sa liste des blessés.</li>
          <li>• La colonne <strong>LTIR</strong> affiche <strong>Admissible</strong> quand le joueur respecte les critères du pool (voir Règlements → Blessures et LTIR). Le filtre <strong>Admissibles LTIR seulement</strong> ne garde que ceux-là.</li>
          <li>• La colonne <strong>Dans le pool</strong> indique quel pooler possède le joueur et son type de roster (actif/réserviste/recrue/LTIR), ou <strong>Disponible</strong> si personne. Le filtre <strong>Mes joueurs seulement</strong> (une fois connecté) ne garde que tes propres joueurs blessés, peu importe leur statut.</li>
          <li>• Un badge rouge <strong>Blessé</strong> ou vert <strong>Admissible LTIR</strong> apparaît aussi directement sur les joueurs actifs et réservistes (Mon alignement, Tous les alignements) et dans les menus de Gestion d&apos;effectifs. Survole-le pour voir le détail.</li>
          <li>• Un badge violet <strong>AHL</strong> indique qu&apos;un joueur est dans l&apos;alignement d&apos;un club de la Ligue américaine (et dans aucun alignement de la LNH). Il apparaît dans les alignements, Gestion d&apos;effectifs, Mes listes, Meilleurs joueurs disponibles, Statistiques, Contrats LNH, la recherche et la fiche du joueur. Vérifié une fois par jour : un renvoi ou un rappel peut donc prendre jusqu&apos;à une journée à paraître.</li>
          <li>• Un badge gris <strong>Scratch</strong> (healthy scratch) suivi d&apos;un nombre indique un joueur laissé de côté : il est dans l&apos;alignement de son équipe de la LNH, n&apos;est pas blessé, mais n&apos;a joué aucun de ses derniers matchs (le nombre). Il paraît à partir de quelques matchs consécutifs, un peu plus pour un gardien. Même mise à jour quotidienne, mêmes pages que le badge AHL, avec un filtre dans Statistiques et Meilleurs joueurs disponibles.</li>
          <li>• Un marqueur ambre <strong>⚠ CBS≠ESPN</strong> signale que les deux sources annoncent des dates de retour sensiblement différentes — à vérifier par toi-même avant de décider.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-gardiens-partants',
    tab: 'guide',
    title: 'Gardiens partants',
    keywords: 'gardiens partants starting goalies daily faceoff goaliepost dobber confirme probable ce soir',
    href: '/statistiques/gardiens-partants',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Soir de match → Gardiens partants</strong>{' '}: le gardien prévu de chaque équipe pour les
          matchs de la soirée, selon Daily Faceoff et Goaliepost (DobberHockey). Mis à jour automatiquement aux 10 minutes.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• <strong>Confirmé</strong> : au moins une source confirme le partant. <strong>Probable</strong> : partant prévu, pas encore confirmé.</li>
          <li>• <strong>Sources en désaccord</strong> : les deux sites ne prévoient pas le même gardien ; les deux noms sont affichés.</li>
          <li>• <strong>Non disponible</strong> : aucune source n&apos;a encore annoncé de gardien, ou les sites ne répondent pas pour l&apos;instant.</li>
          <li>• Le propriétaire de chaque gardien dans le pool est indiqué, ou <strong>Disponible</strong> si personne ne l&apos;a.</li>
          <li>• Sur l&apos;accueil, la carte <strong>Gardiens du pool ce soir</strong> montre tes gardiens et ceux des autres poolers dont l&apos;équipe joue, avec <strong>Ne devrait pas jouer</strong> quand un autre gardien est prévu.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-projections',
    tab: 'guide',
    title: 'Projections',
    keywords: 'projections nhl.com cbs tendance points par match saison derniere progression disponible filtre',
    href: '/statistiques/projections',
    screenshot: '/guide/projections.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Statistiques → Projections</strong>{' '}— regroupe en un seul tableau ce qui est normalement
          visible joueur par joueur dans le panneau détail (cliquable depuis n&apos;importe quelle page via le nom d&apos;un joueur).
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Colonnes <strong>NHL.com</strong>, <strong>CBS</strong>, <strong>Pool Pro</strong> et <strong>Hockey Le Magazine</strong> : projections externes, mises à jour ponctuellement.</li>
          <li>• <strong>Saison dernière</strong> : total réel de la saison précédente.</li>
          <li>• <strong>Pts/Match (tend.)</strong> et <strong>Tendance 3 saisons</strong> : rythme pondéré sur les dernières saisons réelles (repère rapide, pas une vraie projection) — ignore les saisons à moins de 10 matchs pour éviter un chiffre faussé par un tout petit échantillon.</li>
          <li>• <strong>Progression</strong> (↑ / ↓ / →) : compare le rythme des 2 dernières saisons qualifiées.</li>
          <li>• Séparé en onglets Attaquants / Défenseurs / Gardiens, avec le même point vert de disponibilité que Statistiques LNH.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-analytique',
    tab: 'guide',
    title: 'Analytique',
    keywords: 'analytique stats statistiques avancees outil analyse moneypuck buts attendus xb corsi pdo rendement salaire tendance ecart gardiens',
    href: '/analytique/stats-avancees',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Le menu <strong>Analytique</strong> regroupe deux pages pour creuser plus loin que les buts et les passes. Les données viennent de MoneyPuck.com et sont mises à jour chaque jour. Trios et paires est dans le menu <strong>Soir de match</strong>.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• <strong>Statistiques avancées</strong> : un tableau par saison, pour les patineurs ou les gardiens, selon la situation de jeu (toutes, 5 contre 5, avantage ou désavantage numérique). Ouvre « Définitions des colonnes » pour savoir ce que chaque sigle mesure, et clique un en-tête pour trier.</li>
          <li>• <strong>Outil d&apos;analyse</strong> : choisis deux mesures (ou une des questions prêtes, comme « Rendement ») pour les voir sur un graphique. La ligne de tendance montre ce qui est attendu ; l&apos;écart de chaque joueur dit s&apos;il fait mieux ou moins bien. Patineurs ou gardiens (victoires, blanchissages, buts sauvés).</li>
          <li>• <strong>Évolution</strong> : la question prête « Évolution » compare la même mesure d&apos;une saison à la suivante ; au-dessus de la diagonale, le joueur progresse. La fiche d&apos;un joueur montre aussi ses stats avancées saison par saison, depuis 2020-21.</li>
          <li>• <strong>Trios et paires</strong> (menu Soir de match, source Daily Faceoff) : l&apos;alignement actuel d&apos;une équipe — les quatre trios, les trois paires, les gardiens et les deux unités d&apos;avantage numérique. Un joueur du premier trio et de la première unité d&apos;avantage numérique a plus de chances de produire. La fiche d&apos;un joueur indique aussi son trio et ses partenaires.</li>
          <li>• Filtre par position, par pooler ou « Disponibles seulement » pour repérer un agent libre sous-estimé, et fixe un salaire maximum selon ton espace sous le plafond.</li>
          <li>• Clique un nom ou un point du graphique pour ouvrir la fiche du joueur.</li>
          <li>• Ce sont des aides à la décision : une tendance calculée sur une saison ne garantit rien pour la suivante.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-joueurs',
    tab: 'guide',
    title: 'Contrats LNH',
    keywords: 'contrats lnh joueurs salaire cap statut elc rfa ufa disponibilite table',
    href: '/joueurs',
    screenshot: '/guide/contrats-lnh.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Contrats LNH</strong> dans le menu — la table complète des joueurs de la LNH.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Contrat et salaire (<strong>cap number</strong>) par saison pour chaque joueur.</li>
          <li>• Statut de contrat : <strong>ELC</strong> (entrée), <strong>RFA</strong> ou <strong>UFA</strong>.</li>
          <li>• Même pastille de disponibilité que les pages de statistiques.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-draft-center',
    tab: 'guide',
    title: 'Classement pré-repêchage',
    keywords: 'classement pre repechage prospects draft center rang sources annee',
    href: '/draft-center',
    screenshot: '/guide/draft-center.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Prospects LNH → Classement pré-repêchage</strong>.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Classement des prospects du <strong>prochain repêchage LNH</strong>, en combinant plusieurs sources externes en un rang moyen.</li>
          <li>• Filtrable par <strong>année de repêchage</strong> pour revoir les cuvées précédentes.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-repechage',
    tab: 'guide',
    title: 'Repêchage LNH',
    keywords: 'repechage lnh resultats reel rondes equipe stats junior 2026',
    href: '/repechage',
    screenshot: '/guide/repechage-lnh.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Prospects LNH → Repêchage LNH</strong> — les résultats réels du repêchage de la LNH.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Couvre les <strong>5 dernières années</strong> (la fenêtre de protection recrue du pool), ronde par ronde, avec l&apos;équipe LNH qui a sélectionné chaque joueur.</li>
          <li>• Pour le repêchage <strong>2026</strong> : équipe junior/université, matchs joués et points de la dernière saison amateur.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-repechage-recrues',
    tab: 'guide',
    title: 'Repêchage des recrues',
    keywords: 'repechage interne recrues pool saison qui a repeche qui',
    href: '/repechage-recrues',
    screenshot: '/guide/repechage-recrues.png',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Repêchage annuel des poolers → Repêchage des recrues</strong> — le tableau du repêchage des recrues propre au pool lui-même.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Qui a repêché qui, par saison, avec un sélecteur pour revoir les éditions précédentes.</li>
        </ul>
      </div>
    ),
  },

  {
    id: 'guide-copie-de-secours',
    tab: 'guide',
    title: 'Copie de secours',
    keywords: 'copie secours backup telecharger hors ligne fichier html excel panne sauvegarde',
    href: '/copie-de-secours',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Accède-y via <strong>Aide → Copie de secours</strong>{' '}— tout le pool dans un seul fichier, au cas où l&apos;app serait hors service.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Le fichier contient les alignements de tous les poolers, les contrats LNH, les choix de repêchage et le journal des mouvements.</li>
          <li>• Ouvre-le dans ton navigateur (double-clic) : il fonctionne sans connexion Internet.</li>
          <li>• Les ajustements que tu y fais restent enregistrés dans ton navigateur seulement — ils ne modifient jamais l&apos;app.</li>
          <li>• Il est régénéré automatiquement chaque dimanche ; l&apos;administrateur peut aussi le mettre à jour sur demande.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'guide-donnees-vides',
    tab: 'guide',
    title: 'Une page de données semble vide ou incomplète',
    keywords: 'vide bug erreur recharger cache donnees manquantes probleme passager lnh ahl calendrier repechage statistiques',
    content: (
      <div>
        <p className="text-sm text-gray-600 mb-3">
          Les statistiques LNH/AHL, le calendrier et les résultats de repêchage proviennent de sources externes
          et sont gardés en mémoire quelques minutes à quelques heures pour accélérer l&apos;affichage.
        </p>
        <ul className="text-sm text-gray-700 space-y-1.5">
          <li>• Si une de ces pages semble vide ou qu&apos;il y manque des joueurs de façon inattendue, il s&apos;agit le plus souvent d&apos;un <strong>accroc passager</strong> avec la source externe plutôt que d&apos;une vraie perte de données.</li>
          <li>• Sur Statistiques LNH et AHL, un bandeau rouge avec un bouton <strong>Recharger la page</strong> apparaît automatiquement dans ce cas.</li>
          <li>• Ailleurs, un simple rechargement de la page règle généralement le problème.</li>
          <li>• Si ça persiste après quelques essais, utilise <strong>Signaler un problème</strong> (menu de ton compte).</li>
        </ul>
      </div>
    ),
  },

  // ── RÈGLEMENTS ────────────────────────────────────────────────────────────
  {
    id: 'regl-alignement',
    tab: 'reglements',
    title: 'Structure de l\'alignement',
    keywords: 'alignement attaquants defenseurs gardiens reservistes minimum actif roster maximum',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• <strong>12 attaquants</strong>, <strong>6 défenseurs</strong> et <strong>2 gardiens</strong> actifs au maximum.</li>
        <li>• Minimum <strong>2 réservistes</strong> (toutes positions confondues).</li>
        <li>• Une fois la saison officiellement démarrée par l&apos;administrateur, tout mouvement soumis dans Gestion d&apos;effectifs doit laisser ton alignement à exactement ces nombres — un sous-effectif est tout aussi bloquant qu&apos;un dépassement (c&apos;est pour ça que les mouvements groupés existent : libérer et activer en un seul geste, sans jamais passer par un état invalide).</li>
        <li>• <strong>Délai de réactivation</strong> : un joueur désactivé (envoyé en réserve, remis en banque de recrues ou mis sur le LTIR) doit attendre quelques jours avant de redevenir actif ; le délai en vigueur est affiché dans Gestion d&apos;effectifs. Il se compte en <strong>jours complets</strong> (heure de l&apos;Est), peu importe l&apos;heure du changement : avec un délai de 3 jours, un joueur désactivé le 17 peut redevenir actif le 20 dès minuit. Le délai est levé quand il <strong>remplace un joueur actif blessé</strong> (badge Blessé ou Admissible LTIR, pas « De retour au jeu ») désactivé dans le même lot, un pour un, ou quand il comble un poste actif vacant après une mise sur le LTIR, ou dans le lot qui ajoute un joueur réclamé au <strong>ballotage</strong> (un pour un). Après un <strong>échange</strong>, les ajustements faits en confirmant l&apos;échange ne sont pas soumis au délai. Le joueur blessé qui sort est soumis au délai à son tour.</li>
        <li>• <strong>Transparence de l&apos;admin</strong> : l&apos;administrateur n&apos;est jamais bloqué par ces règles (délai de réactivation, durée minimale sur le LTIR, composition, plafond, budget de signatures, ballotage), même pour son propre alignement. Chaque fois qu&apos;il passe outre une règle, le mouvement porte la mention <strong>Règle contournée (admin)</strong> dans l&apos;historique du pooler et dans le Journal des activités, avec la règle en cause.</li>
      </ul>
    ),
  },
  {
    id: 'regl-cap',
    tab: 'reglements',
    title: 'Plafond salarial',
    keywords: 'cap plafond salarial nhl facteur million admin ajustable ltir recrue masse',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• Le cap du pool est fixé par l&apos;administrateur. Il est calculé à partir du plafond salarial LNH de la saison, multiplié par un facteur et arrondi au million supérieur. Le facteur est recalculé chaque été (voir « Calcul du facteur de plafond » ci-dessous).</li>
        <li>• Le facteur et le plafond LNH peuvent être ajustés par l&apos;administrateur avant ou pendant une saison.</li>
        <li>• Seuls les joueurs <strong>actifs</strong> et <strong>réservistes</strong> comptent dans la masse salariale.</li>
        <li>• Les joueurs en <strong>LTIR</strong> et dans la <strong>banque de recrues</strong> ne comptent <em>pas</em> dans la masse.</li>
        <li>• Un joueur <strong>RFA</strong> sans contrat pour la saison compte une masse <strong>estimée</strong> (dernier contrat connu × un facteur, généralement 1,20), affichée « RFA (estimé) », pour éviter qu&apos;il compte 0 $ en attendant sa signature. Un joueur <strong>UFA</strong> sans contrat ne compte pas dans la masse (« UFA (sans contrat) ») — si ce joueur signe ensuite un vrai contrat qui te fait dépasser le cap, tu as un délai (par défaut 7 jours) pour t&apos;ajuster toi-même avant que l&apos;administrateur ne doive intervenir.</li>
      </ul>
    ),
  },
  {
    id: 'regl-facteur',
    tab: 'reglements',
    title: 'Calcul du facteur de plafond',
    keywords: 'facteur plafond cap calcul formule equipe de reve pression marche hausse salaires lambda exemple',
    content: <CapFactorContent />,
  },
  {
    id: 'regl-ltir',
    tab: 'reglements',
    title: 'Blessures et LTIR (admissibilité)',
    keywords: 'ltir ir blessure blesse admissible admissibilite day to day cbs espn source date retour tampon demande approbation admin 14 jours compteur',
    href: '/statistiques/blessures',
    content: <LtirRulesContent />,
  },
  {
    id: 'regl-signatures-saison',
    tab: 'reglements',
    title: 'Signatures d\'agents libres en saison',
    keywords: 'signature signatures agent libre agents libres saison budget standard ltir limite maximum combien remplacer blessure ballotage',
    href: '/gestion-effectifs',
    content: <SigningLimitsContent />,
  },
  {
    id: 'regl-recrues',
    tab: 'reglements',
    title: 'Banque de recrues & protection',
    keywords: 'recrue banque draft repeche elc agent libre protection saisons contrat masse salariale expiration automatique activer liberer',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• Un joueur choisi au <strong>repêchage des recrues du pool</strong> est protégé pendant <strong>5 saisons</strong>, incluant celle de son repêchage : repêché en 2026, il est protégé de 2026-27 à 2030-31. Son contrat n&apos;y change rien : la fin de son ELC ne lui fait pas perdre la protection avant ces 5 saisons.</li>
        <li>• Tout autre joueur (signé comme <strong>agent libre</strong>) est protégé tant que son contrat de la saison est un ELC, sans fenêtre de 5 saisons.</li>
        <li>• Le repêchage des recrues et ses choix se désignent par une seule année : les choix de 2027 servent au repêchage de l&apos;été 2027.</li>
        <li>• Pendant sa protection, tu peux remettre un joueur dans ta banque <strong>quand tu veux</strong> ; une fois la protection terminée, il doit être activé.</li>
        <li>• Un joueur en banque de recrues ne compte pas dans la masse salariale, même s&apos;il joue dans la LNH.</li>
        <li>• Quand la protection expire (5 saisons écoulées pour un repêché, ELC terminé pour un agent libre), la perte du statut recrue est <strong>automatique</strong> : s&apos;il était déjà actif ou réserviste, il reste où il est ; s&apos;il était encore en banque, il est activé automatiquement. Aucune action requise de ta part à ce moment précis.</li>
        <li>• À chaque <strong>changement de saison</strong>, tout joueur actif ou réserviste encore protégé comme recrue est <strong>retourné automatiquement en banque</strong> — ça te montre d&apos;un coup d&apos;œil qui y est encore admissible. Réactive ceux que tu veux garder pendant la pré-saison (Signatures des agents libres).</li>
        <li>• Tu peux toi-même <strong>activer ou remettre en banque</strong> n&apos;importe quelle recrue encore protégée en tout temps, depuis Gestion d&apos;effectifs ou Signatures des agents libres (ce dernier seulement avant le début de la saison).</li>
      </ul>
    ),
  },
  {
    id: 'regl-transactions',
    tab: 'reglements',
    title: 'Transactions & échanges',
    keywords: 'transactions echanges admin nombre delai desactivation agent libre regles gestion effectifs self service',
    href: '/gestion-effectifs',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• Tu proposes toi-même les <strong>échanges entre poolers</strong> (joueurs, choix de repêchage) via l&apos;onglet <strong>Échanges</strong> de Gestion d&apos;effectifs — voir les règles détaillées plus bas. L&apos;admin garde un droit d&apos;approbation sur chacun.</li>
        <li>• Les ajustements sur ton propre alignement (actif/réserviste, libération, recrues) se font en libre-service via <strong>Gestion d&apos;effectifs</strong> une fois la saison démarrée, ou via <strong>Signatures des agents libres</strong> avant le début de la saison.</li>
        <li>• Pour tester l&apos;impact d&apos;un changement ou d&apos;un échange avant de le faire pour de vrai, voir <strong>Simulation</strong> — disponible toute l&apos;année, purement en aperçu.</li>
      </ul>
    ),
  },
  {
    id: 'regl-ballotage',
    tab: 'reglements',
    title: 'Ballotage',
    keywords: 'ballotage reclamer liberer priorite classement delai',
    href: '/gestion-effectifs?tab=ballotage',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• S&apos;applique uniquement aux libérations en <strong>cours de saison</strong> (pas aux libérations de la phase pré-saison).</li>
        <li>• La priorité de réclamation est l&apos;<strong>ordre inverse du classement</strong> au moment précis de la libération — elle ne change pas même si le classement bouge ensuite. <strong>Avant le 1ᵉʳ novembre</strong> (le classement n&apos;a pas encore de sens en tout début de saison), c&apos;est plutôt l&apos;ordre du repêchage des agents libres pré-saison qui sert de priorité. À égalité de points, la plus faible moyenne de points par match passe devant, puis l&apos;ordre du repêchage pré-saison.</li>
        <li>• Réclamable jusqu&apos;à <strong>23 h 59 (heure de l&apos;Est) du <WaiverDeadlineText /></strong>{' '}la libération (délai configurable par l&apos;administrateur) — attribué le lendemain de cette date limite.</li>
        <li>• En cas de réclamations multiples sur le même joueur, seule la priorité tranche.</li>
        <li>• <strong>Personne ne voit qui a réclamé</strong>, pas même l&apos;administrateur (qui est aussi pooler), avant la fin du délai. Les réponses de chacun apparaissent ensuite dans l&apos;historique de l&apos;onglet Ballotage.</li>
        <li>• Une fois gagné, tu as jusqu&apos;à <strong>23 h 59 (heure de l&apos;Est) le deuxième jour après l&apos;attribution</strong> pour l&apos;ajouter toi-même à ton alignement (ex. : attribué lundi à 16 h, à compléter d&apos;ici mercredi 23 h 59), sinon l&apos;administrateur doit intervenir manuellement. La date limite exacte est affichée dans le bandeau, le panneau « À faire » et l&apos;avis reçu. D&apos;ici là, tu peux aussi <strong>renoncer</strong> : le joueur va alors au réclamant suivant dans l&apos;ordre de priorité (qui a son propre délai, calculé de la même façon), ou redevient agent libre. Après le délai, c&apos;est l&apos;administrateur qui décide.</li>
      </ul>
    ),
  },
  {
    id: 'regl-echanges',
    tab: 'reglements',
    title: 'Échanges entre poolers',
    keywords: 'echange transaction proposer accepter refuser approbation admin delai confirmer annulation',
    href: '/gestion-effectifs?tab=echanges',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• Peuvent inclure des joueurs actif/réserviste/recrue et des choix de repêchage, dans n&apos;importe quelle combinaison.</li>
        <li>• Un joueur garde sa <strong>protection recrue</strong>{' '}quand il est échangé. S&apos;il est encore protégé, celui qui le reçoit peut le placer directement dans sa banque de recrues.</li>
        <li>• Le pooler visé peut <strong>accepter</strong>, <strong>refuser</strong>{' '}ou faire une <strong>contre-offre</strong>, qui remplace l&apos;offre actuelle.</li>
        <li>• Une fois accepté, l&apos;<strong>administrateur doit approuver</strong> avant que quoi que ce soit ne bouge.</li>
        <li>• Une fois approuvé, les deux poolers ont un délai (configurable par l&apos;administrateur, par défaut 3 jours) pour confirmer que le résultat respecte leurs limites d&apos;alignement (12/6/2 + cap).</li>
        <li>• Si l&apos;un des deux ne confirme pas à temps, l&apos;échange est <strong>annulé pour les deux</strong> — rien n&apos;a changé, à refaire au besoin.</li>
        <li>• L&apos;échange prend effet à la <strong>seconde confirmation</strong>. Si un match d&apos;un joueur impliqué est déjà commencé ce jour-là, il prend effet <strong>le lendemain</strong> : les matchs du jour restent à l&apos;ancien propriétaire.</li>
        <li>• S&apos;applique uniquement en <strong>cours de saison</strong> — un échange en pré-saison se fait par l&apos;administrateur.</li>
      </ul>
    ),
  },
  {
    id: 'regl-agents-libres',
    tab: 'reglements',
    title: 'Signatures des agents libres (pré-saison)',
    keywords: 'repechage signatures agents libres presaison ordre tour phase liberation passer signature admin',
    href: '/repechage-agents-libres',
    content: (
      <ul className="text-sm text-gray-700 space-y-1.5">
        <li>• Se déroule avant le début de chaque nouvelle saison, une fois le repêchage des recrues terminé.</li>
        <li>• Une <strong>phase de libération</strong> permet d&apos;abord à chaque pooler d&apos;ajuster sa masse salariale (libérer des joueurs signés) avant que le repêchage débute.</li>
        <li>• Le repêchage se déroule ensuite <strong>à tour de rôle</strong>, selon un ordre déterminé par l&apos;administrateur — tu peux signer un agent libre pendant ton tour ou <strong>passer</strong>.</li>
        <li>• Actif ↔ réserviste et l&apos;activation/retrait de tes recrues de banque restent toujours permis, peu importe la phase en cours.</li>
        <li>• La saison ne peut démarrer que lorsque tous les poolers ont déclaré leur alignement <strong>prêt</strong> et respectent les limites du pool.</li>
      </ul>
    ),
  },
]

const TAB_LABELS: Record<TabId, string> = {
  installation: 'Installation',
  guide: "Guide d'utilisation",
  reglements: 'Règlements',
}

function normalize(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

export default function AideTabs({ ltirSettings, signingLimits, capFactor, waiverClaimDays, ltirMinDays = 0 }: { ltirSettings: LtirSettings; signingLimits: SigningLimits | null; capFactor: CapFactorInfo | null; waiverClaimDays: number; ltirMinDays?: number }) {
  const [activeTab, setActiveTab] = useState<TabId>('installation')
  const [query, setQuery] = useState('')

  const trimmed = query.trim()
  const isSearching = trimmed.length >= 2

  const results = useMemo(() => {
    if (!isSearching) return null
    const q = normalize(trimmed)
    return SECTIONS.filter(s =>
      normalize(s.title).includes(q) || normalize(s.keywords).includes(q)
    )
  }, [isSearching, trimmed])

  const tabSections = SECTIONS.filter(s => s.tab === activeTab)

  const tabs: TabId[] = ['installation', 'guide', 'reglements']

  return (
    <LtirSettingsContext.Provider value={ltirSettings}>
    <LtirMinDaysContext.Provider value={ltirMinDays}>
    <SigningLimitsContext.Provider value={signingLimits}>
    <CapFactorContext.Provider value={capFactor}>
    <WaiverDaysContext.Provider value={waiverClaimDays}>
    <div className="max-w-3xl mx-auto px-4 py-10">
      <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
        <div>
          {/* Titre : bandeau de section du layout (SectionEyebrow, Navbar.tsx). */}
          <p className="text-sm text-gray-500 mt-1">Guide d&apos;utilisation et règlements du pool.</p>
        </div>
        <Link
          href="/a-propos"
          className="text-sm text-blue-600 hover:text-blue-700 hover:underline font-medium whitespace-nowrap"
        >
          Voir le tour d&apos;horizon des fonctionnalités →
        </Link>
      </div>

      {/* Barre de recherche */}
      <div className="relative mb-6">
        <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Rechercher dans l'aide…"
          className="w-full pl-9 pr-4 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {query && (
          <button onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
        )}
      </div>

      {isSearching ? (
        /* ── MODE RECHERCHE ── */
        <div className="space-y-3">
          {results && results.length > 0 ? (
            <>
              <p className="text-xs text-gray-500 mb-2">{results.length} résultat{results.length > 1 ? 's' : ''} pour « {trimmed} »</p>
              {results.map(s => (
                <SectionCard key={s.id} s={s} badge={TAB_LABELS[s.tab]} />
              ))}
            </>
          ) : (
            <div className="text-center py-16 text-gray-400 text-sm">
              Aucun résultat pour « {trimmed} »
            </div>
          )}
        </div>
      ) : (
        /* ── MODE ONGLETS ── */
        <>
          {/* Onglets */}
          <div className="flex border-b mb-6">
            {tabs.map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  activeTab === tab
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                }`}
              >
                {TAB_LABELS[tab]}
              </button>
            ))}
          </div>

          {/* Contenu de l'onglet actif */}
          {activeTab === 'installation' && (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">
                Cap Crunch est une application web progressive (PWA). Tu peux l&apos;installer sur ton appareil pour y accéder comme une application normale, sans passer par un navigateur.
              </p>
              {tabSections.map(s => (
                <SectionCard key={s.id} s={s} />
              ))}
            </div>
          )}

          {activeTab === 'guide' && (
            <div className="space-y-4">
              {tabSections.map(s => (
                <SectionCard key={s.id} s={s} />
              ))}
            </div>
          )}

          {activeTab === 'reglements' && (
            <div className="space-y-4">
              <div className="bg-blue-50 border border-blue-200 rounded-lg px-5 py-4 text-sm text-blue-800">
                Ces règlements sont évolutifs et seront mis à jour au fur et à mesure que les règles sont clarifiées ou que de nouvelles fonctionnalités sont implémentées.
              </div>
              {tabSections.map(s => (
                <SectionCard key={s.id} s={s} />
              ))}
            </div>
          )}

          <p className="text-xs text-gray-400 text-right mt-8">Dernière mise à jour : septembre 2026</p>
        </>
      )}
    </div>
    </WaiverDaysContext.Provider>
    </CapFactorContext.Provider>
    </SigningLimitsContext.Provider>
    </LtirMinDaysContext.Provider>
    </LtirSettingsContext.Provider>
  )
}
