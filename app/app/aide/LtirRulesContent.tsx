'use client'

import { createContext, useContext } from 'react'
import { DEFAULT_LTIR_SETTINGS, type LtirSettings } from '@/lib/ltirEligibility'

// Seuils LTIR configurés par l'admin (app_settings, David 2026-09-25) — fournis par page.tsx via
// AideTabs, pour que Règlements → Blessures et LTIR affiche toujours les valeurs appliquées.
export const LtirSettingsContext = createContext<LtirSettings>(DEFAULT_LTIR_SETTINGS)
// Durée minimale sur LTIR de la saison active (pool_seasons.duree_min_ltir_jours, David 2026-11-08).
export const LtirMinDaysContext = createContext<number>(0)

function jours(n: number): string {
  return `${n} jour${n > 1 ? 's' : ''}`
}

export default function LtirRulesContent() {
  const t = useContext(LtirSettingsContext)
  const minDays = useContext(LtirMinDaysContext)
  return (
    <div className="text-sm text-gray-700 space-y-4">
      <div>
        <p className="font-medium text-gray-800 mb-1.5">Mettre un joueur sur le LTIR</p>
        <ul className="space-y-1.5">
          <li>• Un joueur <strong>actif ou réserviste</strong> peut être mis sur le LTIR, pourvu qu&apos;il soit admissible (voir plus bas).</li>
          <li>• Depuis <strong>Gestion d&apos;effectifs</strong>, choisis <strong>LTIR</strong> (ou <strong>LTIR + signature</strong> pour signer un agent libre dans le même geste, comme actif ou réserviste, à ton choix).</li>
          <li>• <strong>Joueur admissible</strong> (badge vert « Admissible LTIR ») : la mise sur LTIR s&apos;applique <strong>tout de suite</strong>, sans approbation, avec le reste du panier. L&apos;administrateur en est avisé et pourrait la corriger advenant un bogue ou une blessure mal évaluée.</li>
          <li>• <strong>Joueur pas encore admissible</strong> (ex. : blessure annoncée, mais pas encore confirmée par deux sources) : ton panier est plutôt envoyé à l&apos;administrateur comme <strong>demande</strong>, qu&apos;il approuve selon son jugement.</li>
          <li>• Tu peux ajuster ton alignement dans le <strong>même panier</strong> (activer un réserviste, en mettre un autre en réserve…) : tout le panier s&apos;applique d&apos;un coup (tout de suite, ou à l&apos;approbation pour une demande), et c&apos;est l&apos;alignement final qui doit être conforme. Une seule mise sur LTIR par panier.</li>
          <li>• En <strong>pré-saison</strong> (avant le début de la saison), la demande se fait plutôt depuis <strong>Signatures des agents libres</strong> → Mon alignement : bouton <strong>Demander LTIR</strong> à côté d&apos;un joueur actif ou réserviste admissible, même approbation par l&apos;administrateur.</li>
          <li>• Pour une demande : tant que l&apos;administrateur n&apos;a pas décidé, un bandeau <strong>En attente d&apos;approbation</strong> s&apos;affiche et tu peux annuler ta demande.</li>
          <li>• Une demande approuvée prend effet <strong>à l&apos;heure de ta demande</strong>, pas à celle de l&apos;approbation — une approbation tardive ne te pénalise pas. Comme pour tout mouvement, si un match d&apos;un joueur touché par ta demande est déjà commencé quand tu la soumets, elle prend effet le lendemain, avant les matchs.</li>
          <li>• Un joueur sur le LTIR ne compte pas dans ta masse salariale et ne rapporte aucun point.</li>
          <li>• Le <strong>retour du LTIR</strong> se fait par toi, depuis <strong>Gestion d&apos;effectifs</strong> → <strong>Retour LTIR</strong>, comme actif ou comme réserviste. L&apos;effet est immédiat et ton alignement doit rester conforme (12/6/2, 2 réservistes, plafond) : ajoute au besoin d&apos;autres mouvements au même lot. Le joueur actif que tu désactives en échange peut aller en réserve, sur le LTIR, ou retourner dans ta banque de recrues s&apos;il est encore protégé.</li>
          {minDays > 0 && (
            <li>• <strong>Durée minimale</strong> : un joueur mis sur le LTIR y reste au moins <strong>{jours(minDays)}</strong> (jours complets, heure de l&apos;Est), même s&apos;il rejoue avant. Deux exceptions permettent de le réintégrer plus tôt, <strong>dans le même panier</strong>, un pour un et pour un joueur de la <strong>même position</strong> : tu mets sur le LTIR un joueur admissible au LTIR (badge vert) — le panier attend alors l&apos;approbation de l&apos;administrateur, comme toute mise sur LTIR — ou tu envoies dans tes réservistes ou ta banque de recrues un actif blessé en ce moment (badge rouge ou vert) qui n&apos;est pas dans la Ligue américaine — effet immédiat.</li>
          )}
          <li>• Dès qu&apos;un joueur sur le LTIR <strong>rejoue un match de la LNH</strong>, tu reçois une notification (l&apos;administrateur aussi) et tu as <strong>{jours(t.returnDeadlineDays)}</strong> pour le remettre dans ton alignement{minDays > 0 && <> (s&apos;il rejoue avant la fin de sa durée minimale, ce délai commence seulement à la fin de celle-ci)</>}. Un bandeau dans Gestion d&apos;effectifs (et le bouton À faire) te rappelle la date limite et, pendant la durée minimale, à partir de quand tu pourras le réintégrer. Passé ce délai, c&apos;est l&apos;administrateur qui décide de la suite.</li>
          <li>• Pendant ce délai, le joueur reste sur le LTIR : il ne rapporte toujours aucun point et son salaire ne compte toujours pas.</li>
          <li>• S&apos;il <strong>se blesse de nouveau</strong> avant que tu l&apos;aies remis dans ton alignement et qu&apos;il manque <strong>{t.relapseGames} match{t.relapseGames > 1 ? 's' : ''} de suite</strong> de son équipe, le retour obligatoire est annulé et il reste sur le LTIR. Avant ce seuil, la date limite continue de courir. Un nouveau délai de <strong>{jours(t.returnDeadlineDays)}</strong> repart à son prochain match.</li>
        </ul>
      </div>
      <div>
        <p className="font-medium text-gray-800 mb-1.5">Quand un joueur est-il « admissible » ?</p>
        <p className="mb-1.5">Les règles sont vérifiées dans cet ordre ; la première qui s&apos;applique décide :</p>
        <ol className="space-y-1.5 list-decimal pl-5">
          <li><strong>A joué un match de la LNH depuis moins de {jours(t.recentGameDays)}</strong>, après que sa blessure a été listée → <strong>pas admissible</strong>, même s&apos;il apparaît encore sur les listes de blessés (elles sont souvent en retard de quelques jours). Son badge indique « De retour au jeu ». S&apos;il se blesse de nouveau et manque <strong>{t.relapseGames} match{t.relapseGames > 1 ? 's' : ''} de suite</strong> de son équipe, cette règle ne s&apos;applique plus : on passe aux règles suivantes.</li>
          <li><strong>Placé sur la liste des blessés (IR) par son équipe LNH</strong> → admissible, peu importe la date de retour annoncée. On colle à la réalité de la LNH.</li>
          <li><strong>Absence prévue de {jours(t.returnMinDays)} ou plus</strong>, du début de l&apos;absence jusqu&apos;à la date de retour annoncée, et il reste au moins <strong>{jours(t.returnBufferDays)}</strong> avant cette date → admissible. L&apos;absence commence le lendemain de son dernier match (ou le jour où la blessure est apparue dans les sources). Exemple : dernier match le 27 octobre, retour annoncé le 14 novembre = 18 jours d&apos;absence, admissible jusqu&apos;au {t.returnBufferDays > 0 ? `${14 - t.returnBufferDays} novembre` : '14 novembre'}.</li>
          <li><strong>Absence prévue plus courte</strong>, <strong>retour dans moins de {jours(t.returnBufferDays)}</strong>, ou date dépassée depuis moins de {jours(t.graceDays)} → <strong>pas admissible</strong>, même si le joueur est blessé depuis longtemps. C&apos;est une <strong>période tampon</strong> : un joueur annoncé de retour le 2 octobre ne peut pas être mis sur le LTIR à la veille de son retour. Il faut d&apos;abord voir la blessure se prolonger.</li>
          <li><strong>Blessé depuis {jours(t.injuredMinDays)} ou plus</strong>, sans date de retour, ou toujours sur la liste {jours(t.graceDays)} après sa date de retour prévue (la blessure se prolonge) → admissible. Couvre notamment le « day-to-day » qui traîne.</li>
        </ol>
      </div>
      <div>
        <p className="font-medium text-gray-800 mb-1.5">D&apos;où viennent les données et comment on les recoupe</p>
        <ul className="space-y-1.5">
          <li>• Trois sources sont consultées chaque jour : <strong>CBS Sports</strong>, <strong>ESPN</strong> et <strong>MoneyPuck</strong>. Un joueur est considéré blessé seulement si <strong>au moins 2 sources sur 3</strong> le rapportent. S&apos;il n&apos;apparaît que dans une seule, il est affiché « À confirmer » sur la page Blessures, sans badge ni admissibilité au LTIR.</li>
          <li>• Une mise sur la liste des blessés (IR) par l&apos;équipe LNH compte dès qu&apos;une des sources la rapporte, pourvu que la blessure soit confirmée.</li>
          <li>• Pour la date de retour, celle de CBS a priorité, puis celle d&apos;ESPN, puis celle de MoneyPuck.</li>
          <li>• Si CBS et ESPN donnent des dates de retour à {jours(t.disagreementDays)} d&apos;écart ou plus, le marqueur <strong>⚠ CBS≠ESPN</strong> le signale, mais le calcul reste basé sur CBS.</li>
          <li>• Les dates sont lues dans le texte de la source (ex. « until at least Oct 2 »). Un statut sans date précise (ex. « Day-to-Day ») compte comme « aucune date de retour ».</li>
        </ul>
      </div>
      <div>
        <p className="font-medium text-gray-800 mb-1.5">Le compteur de durée de la blessure</p>
        <ul className="space-y-1.5">
          <li>• Il démarre le premier jour où le joueur apparaît dans l&apos;une des trois sources, et continue tant qu&apos;au moins une le liste.</li>
          <li>• Quand le joueur disparaît de toutes les sources (rétabli), le compteur est remis à zéro. S&apos;il se blesse de nouveau, un nouveau compteur repart de zéro.</li>
          <li>• Pour éviter qu&apos;un simple oubli des sources efface une blessure de plusieurs semaines, un joueur n&apos;est retiré qu&apos;après <strong>{jours(t.removalAbsenceDays)} d&apos;absence consécutifs</strong> de toutes les sources. Un joueur tout juste rétabli peut donc rester affiché blessé un peu plus longtemps.</li>
          <li>• Le suivi a commencé fin septembre 2026 : pour un joueur déjà blessé avant, le compteur part de ce moment-là, pas de sa vraie date de blessure.</li>
        </ul>
      </div>
      <div>
        <p className="font-medium text-gray-800 mb-1.5">À garder en tête</p>
        <ul className="space-y-1.5">
          <li>• Le badge <strong>Admissible</strong> est une <strong>aide à la décision</strong>, pas un droit automatique : l&apos;administrateur garde le dernier mot et peut approuver ou refuser selon son jugement (ex. une information plus récente que la dernière mise à jour quotidienne).</li>
          <li>• Les délais ci-dessus peuvent être ajustés par l&apos;administrateur après discussion avec les poolers — cette page affiche toujours les valeurs en vigueur.</li>
          <li>• Les données sont mises à jour une fois par jour — une blessure annoncée ce matin peut n&apos;apparaître qu&apos;au prochain passage.</li>
          <li>• Les joueurs sont associés par nom et équipe. Si un badge te semble attribué au mauvais joueur, signale-le via <strong>Signaler un problème</strong>.</li>
        </ul>
      </div>
    </div>
  )
}
