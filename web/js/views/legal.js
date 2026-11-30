// Pages d'information légale, accessibles sans connexion (LCEN art. 6, art. 82 loi
// Informatique et Libertés, accessibilité, conditions d'utilisation).
// Texte statique construit avec h() uniquement (jamais innerHTML).
// Version éditable du contenu : docs/MENTIONS_LEGALES.md. Les champs « [À COMPLÉTER : …] »
// doivent être renseignés par le bureau du club avant la mise en production.
import { h } from '../dom.js';
import { SUPABASE_URL } from '../config.js';

// ---------- Informations sur l'éditeur (à compléter par le bureau) ----------
export const EDITOR = {
  name: '[À COMPLÉTER : dénomination exacte de l’association]',
  form: '[À COMPLÉTER : forme juridique, ex. association déclarée (loi 1901)]',
  seat: '[À COMPLÉTER : adresse du siège social]',
  ids: '[À COMPLÉTER : numéro RNA (W…) et, le cas échéant, SIREN]',
  director: '[À COMPLÉTER : nom du président ou de la présidente, représentant légal]',
  email: '[À COMPLÉTER : adresse email de contact du club]',
  phone: '[À COMPLÉTER : numéro de téléphone de contact, facultatif si l’email suffit]',
};

export const LAST_UPDATE = '30 novembre 2026';

// Pages publiques : chemin -> [titre, fonction de contenu]
export const LEGAL_PAGES = {
  '/mentions-legales': ['Mentions légales', legalNoticeContent],
  '/stockage': ['Stockage sur votre appareil', storageContent],
  '/accessibilite': ['Accessibilité', accessibilityContent],
  '/cgu': ['Conditions d’utilisation', termsContent],
};

// Pied de page commun (écrans de connexion et application).
export function legalFooter() {
  const links = [
    ['/confidentialite', 'Confidentialité'],
    ['/mentions-legales', 'Mentions légales'],
    ['/cgu', 'Conditions d’utilisation'],
    ['/stockage', 'Stockage sur votre appareil'],
    ['/accessibilite', 'Accessibilité'],
  ];
  const items = [];
  links.forEach(([path, label], i) => {
    if (i) items.push(' · ');
    items.push(h('a', { href: '#' + path }, label));
  });
  return h('footer', { class: 'footer' }, h('nav', { 'aria-label': 'Informations légales' }, items));
}

const sec = (title, ...body) => h('section', {}, h('h2', {}, title), ...body);
const p = (...c) => h('p', {}, ...c);
const ul = (...items) => h('ul', {}, items.map((i) => h('li', {}, i)));
const updated = () => h('p', { class: 'muted small' }, 'Dernière mise à jour : ' + LAST_UPDATE + '.');

// Hôte Supabase réel (sans le protocole), pour nommer précisément la clé de session.
function supabaseRef() {
  try { return new URL(SUPABASE_URL).hostname.split('.')[0]; } catch { return '<projet>'; }
}

// ---------- Mentions légales (LCEN, art. 6 III) ----------
export function legalNoticeContent() {
  return h('article', { class: 'prose' },
    h('h1', {}, 'Mentions légales'),
    p('Informations publiées en application de l’article 6, III de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l’économie numérique.'),
    sec('Éditeur',
      ul(
        'Dénomination : ' + EDITOR.name,
        'Forme juridique : ' + EDITOR.form,
        'Siège : ' + EDITOR.seat,
        'Identification : ' + EDITOR.ids,
        'Contact : ' + EDITOR.email,
        'Téléphone : ' + EDITOR.phone),
      p('L’application est un outil interne de gestion de la section technique de wushu (cours, présences, grades). Elle est réservée aux personnes disposant d’un compte validé par le club et n’est pas un service commercial.')),
    sec('Directeur de la publication',
      p(EDITOR.director + ', en qualité de représentant légal de l’association.')),
    sec('Hébergement',
      p('L’application s’appuie sur plusieurs hébergeurs :'),
      ul(
        'Site (fichiers statiques de l’application) : GitHub Pages, service de GitHub, Inc. (filiale de Microsoft Corporation), États-Unis. Adresse et téléphone : [À VÉRIFIER auprès de l’hébergeur].',
        'Base de données, authentification et coffre de clés : Supabase, Inc., États-Unis. Les données de l’application sont stockées dans la région Union européenne (Francfort, Allemagne, eu-central-1), sur l’infrastructure d’Amazon Web Services. Adresse et téléphone : [À VÉRIFIER auprès de l’hébergeur].',
        'Service d’envoi des notifications aux administrateurs : Cloudflare, Inc., États-Unis (Workers et base D1). Il ne traite que les abonnements aux notifications des administrateurs. Adresse et téléphone : [À VÉRIFIER auprès de l’hébergeur].')),
    sec('Données personnelles',
      p('Le traitement des données est décrit dans la ', h('a', { href: '#/confidentialite' }, 'politique de confidentialité'),
        '. L’usage du stockage de votre appareil est décrit sur la page ', h('a', { href: '#/stockage' }, 'Stockage sur votre appareil'), '.')),
    sec('Propriété intellectuelle',
      p('Le code source de l’application est publié dans un dépôt public. [À COMPLÉTER : licence du code source, aucune licence n’étant déclarée à ce jour.] Les contenus saisis par le club (cours, comptes rendus) appartiennent au club.')),
    sec('Signaler un contenu ou un problème',
      p('Écrivez à : ' + EDITOR.email + '.')),
    updated());
}

// ---------- Stockage sur votre appareil (art. 82 loi Informatique et Libertés) ----------
export function storageContent() {
  const ref = supabaseRef();
  const row = (name, where, what, life) => h('tr', {},
    h('td', { 'data-label': 'Nom' }, h('code', {}, name)),
    h('td', { 'data-label': 'Emplacement' }, where),
    h('td', { 'data-label': 'Contenu et finalité' }, what),
    h('td', { 'data-label': 'Durée' }, life));
  return h('article', { class: 'prose' },
    h('h1', {}, 'Stockage sur votre appareil'),
    p('L’application ne dépose aucun cookie et n’utilise aucun traceur publicitaire, aucun outil de mesure d’audience et aucun service tiers de suivi.'),
    p('Elle enregistre uniquement, dans le navigateur, les éléments strictement nécessaires au service que vous demandez (rester connecté, déconnexion automatique, fonctionnement hors ligne de la coque de l’application, notifications choisies par un administrateur). Ces éléments sont exemptés de consentement (article 82 de la loi Informatique et Libertés) ; ils sont listés ici pour votre information.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table responsive' },
      h('thead', {}, h('tr', {}, ['Nom', 'Emplacement', 'Contenu et finalité', 'Durée'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {},
        row(`sb-${ref}-auth-token`, 'Stockage local (localStorage)',
          'Session de connexion créée par la bibliothèque Supabase : jetons d’accès et de renouvellement, identifiant et email du compte, nom affiché. Permet de rester connecté.',
          'Supprimée à la déconnexion, y compris la déconnexion automatique après 30 minutes d’inactivité. Si le navigateur est fermé sans déconnexion, elle reste sur l’appareil jusqu’à la prochaine ouverture de l’application.'),
        row(`sb-${ref}-auth-token-code-verifier`, 'Stockage local (localStorage)',
          'Secret temporaire de sécurité (PKCE) utilisé pendant la connexion avec Google, la confirmation d’email ou la réinitialisation du mot de passe. Selon la version de la bibliothèque, des clés voisines se terminant par « -code-verifier » peuvent apparaître.',
          'Le temps de l’opération ; effacé après usage.'),
        row('club_last_activity', 'Stockage local (localStorage)',
          'Date et heure de votre dernière activité (aucune donnée personnelle). Sert à la déconnexion automatique après 30 minutes d’inactivité, y compris entre onglets.',
          'Supprimé à la déconnexion.'),
        row('club_view_as', 'Stockage de session (sessionStorage)',
          'Administrateurs uniquement : fiche choisie pour l’aperçu « Voir comme » (rôle, identifiant et nom de la fiche).',
          'Effacé en quittant l’aperçu ou en fermant l’onglet.'),
        row('club-wushu-shell-…', 'Cache du service worker (Cache Storage)',
          'Copie des fichiers de l’application (pages, styles, scripts, icônes) pour un chargement rapide et un affichage hors ligne. Aucune donnée de la base n’y est mise en cache.',
          'Remplacé à chaque nouvelle version de l’application.'),
        row('Abonnement aux notifications', 'Navigateur (Push API)',
          'Administrateurs uniquement, et seulement s’ils activent les notifications : abonnement du navigateur au service de notification (adresse technique et clés publiques), également enregistré par le club pour envoyer les rappels.',
          'Jusqu’à la désactivation des notifications ou la déconnexion (suppression tentée à la déconnexion), 400 jours au plus côté club.')))),
    sec('Autres éléments',
      ul(
        'La bibliothèque Supabase peut écrire puis effacer immédiatement une clé de test (commençant par « lswt- ») pour vérifier que le stockage local est disponible.',
        'Les préférences d’affichage du calendrier sont conservées en mémoire seulement, jamais sur l’appareil.',
        'Si vous choisissez « Continuer avec Google », la page de connexion de Google peut déposer ses propres cookies sur le domaine de Google, selon la politique de Google. Le club n’y a pas accès.')),
    sec('Comment les effacer',
      p('Déconnectez-vous pour supprimer la session. Vous pouvez aussi effacer les données du site dans les réglages de votre navigateur (rubrique « données de site » ou « cookies et données de site »). Pour une application installée sur l’écran d’accueil, la désinstaller supprime aussi ces données.')),
    updated());
}

// ---------- Accessibilité (déclaration volontaire) ----------
export function accessibilityContent() {
  return h('article', { class: 'prose' },
    h('h1', {}, 'Accessibilité'),
    p('Le club n’est pas soumis à une obligation légale de déclaration d’accessibilité pour cet outil interne non commercial [À VALIDER par le bureau]. Cette déclaration est volontaire.'),
    sec('État de conformité',
      p('Non évalué. Aucun audit d’accessibilité complet (RGAA ou WCAG) n’a été réalisé. L’application ne revendique donc aucune conformité.')),
    sec('Bonnes pratiques mises en œuvre',
      ul(
        'Langue de la page déclarée (français).',
        'Champs de formulaire associés à un libellé ; boutons sans texte dotés d’un nom accessible.',
        'Indicateur de focus visible au clavier ; fenêtres modales qui gardent le focus et se ferment avec la touche Échap.',
        'Messages d’erreur et de confirmation annoncés aux lecteurs d’écran.',
        'Contrastes des couleurs principales du thème vérifiés par calcul (rapport d’au moins 4,5 pour 1 pour le texte) ; les autres combinaisons restent à vérifier.',
        'Zones cliquables principales d’au moins 44 pixels de haut.')),
    sec('Limites connues',
      ul(
        'Pas de lien d’évitement « Aller au contenu ».',
        'Le titre de l’onglet ne change pas d’une page à l’autre, et le focus n’est pas déplacé vers le contenu après un changement de page.',
        'Navigation complète au clavier et compatibilité avec les lecteurs d’écran non testées de bout en bout.',
        'Certains petits boutons font 36 pixels de haut.')),
    sec('Signaler un problème',
      p('Si vous ne pouvez pas accéder à un contenu ou à une fonction, écrivez à ' + EDITOR.email + ' : le club vous répondra et vous proposera une alternative (par exemple l’envoi de l’information par un autre moyen).')),
    updated());
}

// ---------- Conditions d'utilisation ----------
export function termsContent() {
  return h('article', { class: 'prose' },
    h('h1', {}, 'Conditions d’utilisation'),
    p('Ces conditions s’appliquent à toute personne qui utilise l’application de la section technique de ' + EDITOR.name + '. En créant un compte, vous les acceptez.'),
    sec('1. Objet',
      p('L’application sert à organiser les cours, suivre les présences et les grades, et informer les pratiquants de leur planning et de leur progression. Elle est réservée aux adhérents, enseignants et membres du bureau du club.')),
    sec('2. Compte personnel',
      ul(
        'Votre compte est strictement personnel : ne partagez ni votre mot de passe ni votre session.',
        'Un compte n’accède à rien tant qu’un administrateur ne l’a pas validé ou qu’un code remis par le club n’a pas été saisi.',
        'Prévenez le club sans délai si vous pensez que votre compte a été utilisé par quelqu’un d’autre.')),
    sec('3. Codes d’invitation et d’activation',
      p('Les codes remis par le club sont personnels, à usage limité et à durée limitée. Ne les transmettez à personne d’autre que leur destinataire. Le club peut les révoquer à tout moment.')),
    sec('4. Rôles',
      p('Les droits dépendent du rôle attribué par le club : pratiquant (ses propres données uniquement), enseignant (cours et pratiquants qui lui sont confiés), administrateur (gestion de l’ensemble). Utilisez l’application uniquement pour les besoins de la section.')),
    sec('5. Contenus saisis',
      ul(
        'Il est interdit de saisir des données de santé (maladie, blessure, traitement, allergie, certificat médical), ainsi que des informations sur les opinions, la religion, l’origine ou la vie privée des personnes.',
        'Les notes et comptes rendus doivent rester factuels, objectifs et liés à la pratique sportive. Toute personne concernée peut demander à les consulter.',
        'Les coordonnées des pratiquants ne doivent être consultées et utilisées que pour les besoins du club.')),
    sec('6. Suspension',
      p('Le club peut suspendre ou supprimer un compte en cas de départ du club, de fin de fonction, de non-respect de ces conditions ou de risque pour la sécurité des données.')),
    sec('7. Disponibilité',
      p('L’application est fournie par le club à titre gracieux, sans garantie de disponibilité permanente. Les informations officielles (horaires, annulations) peuvent aussi être communiquées par d’autres moyens.')),
    sec('8. Données personnelles',
      p('Voir la ', h('a', { href: '#/confidentialite' }, 'politique de confidentialité'), '.')),
    sec('9. Droit applicable et contact',
      p('Ces conditions sont soumises au droit français. Contact : ' + EDITOR.email + '.')),
    updated());
}
