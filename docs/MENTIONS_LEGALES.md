# Mentions légales, stockage, accessibilité et conditions d'utilisation

> **Document modèle à faire valider par le bureau du club. Ce n'est pas un avis juridique.**

Version éditable des pages publiques de l'application (`web/js/views/legal.js`, routes `#/mentions-legales`, `#/stockage`, `#/accessibilite`, `#/cgu`). Ces pages sont accessibles **sans connexion** (liens en pied de page de l'écran de connexion, de l'écran « compte en attente » et de l'application). Toute modification ici doit être reportée dans `legal.js`, et inversement. Les informations sur l'éditeur sont centralisées dans la constante `EDITOR` de `legal.js` (une seule saisie suffit pour toutes les pages, y compris la politique de confidentialité).

Dernière mise à jour : 30 novembre 2026.

---

## 1. Mentions légales

Informations publiées en application de l'article 6, III de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l'économie numérique (LCEN). L'absence de ces mentions est un délit (jusqu'à 1 an d'emprisonnement et 75 000 € d'amende pour une personne physique, 375 000 € pour une personne morale).

### Éditeur

| Élément | Valeur |
|---|---|
| Dénomination | [À COMPLÉTER : dénomination exacte de l'association] |
| Forme juridique | [À COMPLÉTER : forme juridique, ex. association déclarée (loi 1901)] |
| Siège | [À COMPLÉTER : adresse du siège social] |
| Identification | [À COMPLÉTER : numéro RNA (W…) et, le cas échéant, SIREN] |
| Contact | [À COMPLÉTER : adresse email de contact du club] |
| Téléphone | [À COMPLÉTER : numéro de téléphone de contact, facultatif si l'email suffit] |

L'application est un outil interne de gestion de la section technique de wushu (cours, présences, grades). Elle est réservée aux personnes disposant d'un compte validé par le club et n'est pas un service commercial.

### Directeur de la publication

[À COMPLÉTER : nom du président ou de la présidente, représentant légal], en qualité de représentant légal de l'association.

### Hébergement

| Hébergeur | Rôle | Adresse et téléphone |
|---|---|---|
| GitHub Pages, service de **GitHub, Inc.** (filiale de Microsoft Corporation), États-Unis | Site (fichiers statiques de l'application) | [À VÉRIFIER auprès de l'hébergeur] |
| **Supabase, Inc.**, États-Unis | Base de données, authentification, coffre de clés (Vault). Données stockées dans la région UE (Francfort, Allemagne, `eu-central-1`), sur l'infrastructure d'Amazon Web Services | [À VÉRIFIER auprès de l'hébergeur] |
| **Cloudflare, Inc.**, États-Unis | Worker et base D1 du service de notifications ; ne traite que les abonnements aux notifications des administrateurs | [À VÉRIFIER auprès de l'hébergeur] |

### Données personnelles

Voir la politique de confidentialité (`#/confidentialite`, version remise aux adhérents : `MENTION_INFORMATION.md`) et la page « Stockage sur votre appareil » (section 2 ci-dessous).

### Propriété intellectuelle

Le code source est publié dans un dépôt public. [À COMPLÉTER : licence du code source, aucune licence n'étant déclarée à ce jour (pas de fichier `LICENSE`).] Les contenus saisis par le club (cours, comptes rendus) appartiennent au club.

### Signaler un contenu ou un problème

Écrire à : [À COMPLÉTER : adresse email de contact du club].

---

## 2. Stockage sur votre appareil

L'application ne dépose **aucun cookie** et n'utilise aucun traceur publicitaire, aucun outil de mesure d'audience et aucun service tiers de suivi.

Elle enregistre uniquement, dans le navigateur, les éléments strictement nécessaires au service demandé. Ils sont exemptés de consentement (article 82 de la loi Informatique et Libertés) ; ils sont listés pour information. Inventaire établi à partir du code (`web/js/supabaseClient.js`, `web/js/auth.js`, `web/js/preview.js`, `web/sw.js`, `web/js/push.js`) et de la bibliothèque `web/vendor/supabase.js`.

| Nom | Emplacement | Contenu et finalité | Durée | Source |
|---|---|---|---|---|
| `sb-<projet>-auth-token` (ici `sb-adjtayveszjaiqhwnndn-auth-token`) | localStorage | Session Supabase : jetons d'accès et de renouvellement, identifiant et email du compte, nom affiché. Permet de rester connecté | Supprimée à la déconnexion (y compris automatique après 30 min d'inactivité). Si le navigateur est fermé sans déconnexion, elle reste jusqu'à la prochaine ouverture | `supabaseClient.js` (`persistSession: true`, stockage par défaut de supabase-js) |
| `sb-<projet>-auth-token-code-verifier` (et clés voisines en `-code-verifier`) | localStorage | Secret PKCE temporaire (connexion Google, confirmation d'email, réinitialisation du mot de passe) | Le temps de l'opération | `supabaseClient.js` (`flowType: 'pkce'`) |
| `club_last_activity` | localStorage | Horodatage de la dernière activité, sans donnée personnelle ; déconnexion automatique après 30 min, y compris entre onglets | Supprimé à la déconnexion | `auth.js` |
| `club_view_as` | sessionStorage | Administrateurs : fiche choisie pour l'aperçu « Voir comme » (rôle, identifiant, nom) | Jusqu'à la sortie de l'aperçu ou la fermeture de l'onglet | `preview.js` |
| `club-wushu-shell-<version>` | Cache Storage (service worker) | Fichiers statiques de l'application ; aucune réponse de Supabase (autre origine, jamais interceptée) | Remplacé à chaque version | `sw.js` |
| Abonnement push | Navigateur (Push API) | Administrateurs qui activent les notifications : endpoint et clés publiques, aussi enregistrés dans `push_subscriptions` | Jusqu'à désactivation ou déconnexion (suppression tentée à la déconnexion, `cleanupPushOnSignOut`) ; 400 jours au plus côté club | `push.js`, migration 006 |

Autres éléments :

- supabase-js peut écrire puis effacer immédiatement une clé de test `lswt-…` pour vérifier la disponibilité du stockage local.
- Les préférences du calendrier restent en mémoire (`views/calendar.js`), jamais sur l'appareil.
- « Continuer avec Google » : la page de connexion de Google peut déposer ses propres cookies sur le domaine de Google ; le club n'y a pas accès.

**Correction de la documentation d'architecture.** Contrairement à l'affirmation « seule clé `club_last_activity` », le navigateur conserve aussi la **session Supabase** (qui contient l'email du compte) en localStorage, un secret PKCE temporaire, `club_view_as` en sessionStorage pour les administrateurs, et le cache du service worker. Cela reste exempté de consentement, mais doit être documenté (fait ici et sur `#/stockage`).

Comment les effacer : se déconnecter ; ou effacer les données du site dans les réglages du navigateur ; ou désinstaller l'application installée sur l'écran d'accueil.

---

## 3. Accessibilité (déclaration volontaire)

Le club n'est pas soumis à une obligation légale de déclaration d'accessibilité pour cet outil interne non commercial [À VALIDER par le bureau] : le RGAA (loi n° 2005-102, art. 47) vise le secteur public et les grandes entreprises ; l'European Accessibility Act (directive 2019/882, applicable depuis le 28 juin 2025) vise des produits et services listés (commerce électronique, banque, transport, etc.). Cette déclaration est volontaire.

**État de conformité : non évalué.** Aucun audit complet (RGAA ou WCAG) n'a été réalisé ; aucune conformité n'est revendiquée.

### Audit rapide du code (30 novembre 2026)

| Point | Constat | Preuve |
|---|---|---|
| Langue | Déclarée | `web/index.html:2` (`lang="fr"`) |
| Libellés de champs | Les champs passent par `field()` qui associe un `<label for>` ; les champs sans libellé visible ont un `aria-label` ou un libellé `.sr-only` | `web/js/dom.js` (`field`), `views/session.js:252` |
| Images | Aucune balise `<img>` dans les vues ; les pastilles et barres graphiques ont `role="img"` et `aria-label` | `views/members.js:12`, `views/stats.js:106` |
| Focus | Indicateur visible (`:focus-visible`, 3 px) ; modales avec piège de focus, Échap et retour du focus | `web/css/app.css:40`, `web/js/dom.js` (`modal`) |
| Annonces | Erreurs `role="alert"`, informations `role="status"`, toasts `aria-live` | `views/authviews.js`, `dom.js` |
| Tableaux | En-têtes `th scope="col"` | `views/admin.js:65` |
| Contraste (calculé) | Texte 15,4:1 ; texte atténué 6,6:1 sur le fond ; blanc sur rouge d'accent 6,7:1 ; liens 8,3:1 ; badges 6,1 à 6,7:1 ; focus 5,6:1. Bordure des champs 3,4:1 (seuil 3:1 pour les composants : conforme). Les couleurs de ceintures (pastilles) ne portent pas seules l'information (libellé présent) | Variables `web/css/app.css:2-21` |
| Taille des cibles | 44 px pour les boutons, liens de navigation, champs ; `.btn-sm` à 36 px (au-dessus du minimum de 24 px des WCAG 2.2, critère 2.5.8) | `web/css/app.css:51,85,99` |
| Lien d'évitement | **Absent** | — |
| Titre de page | **Ne change pas** selon la vue | `web/index.html` (titre fixe) |
| Focus après navigation | **Non déplacé** vers le contenu (`#view` a `tabindex="-1"` mais n'est pas focalisé) | `web/js/main.js` (`routeView`) |
| Navigation clavier et lecteur d'écran | **Non testées** de bout en bout | — |

Actions suggérées (non bloquantes) : ajouter un lien « Aller au contenu », mettre à jour `document.title` par vue, déplacer le focus sur `#view` après chaque changement de route, faire un test avec NVDA ou VoiceOver.

Signaler un problème : [À COMPLÉTER : adresse email de contact du club]. Le club répond et propose une alternative.

---

## 4. Conditions d'utilisation

Ces conditions s'appliquent à toute personne qui utilise l'application de la section technique de [À COMPLÉTER : dénomination exacte de l'association]. En créant un compte, vous les acceptez (mention affichée sur le formulaire d'inscription).

1. **Objet.** Organiser les cours, suivre les présences et les grades, informer les pratiquants. Réservée aux adhérents, enseignants et membres du bureau.
2. **Compte personnel.** Strictement personnel ; ne partagez ni mot de passe ni session. Aucun accès tant qu'un administrateur n'a pas validé le compte ou qu'un code remis par le club n'a pas été saisi. Prévenez le club en cas d'usage frauduleux.
3. **Codes d'invitation et d'activation.** Personnels, à usage et durée limités ; à ne transmettre à personne d'autre que leur destinataire ; révocables à tout moment.
4. **Rôles.** Pratiquant (ses propres données), enseignant (cours et pratiquants confiés), administrateur (ensemble). Usage limité aux besoins de la section.
5. **Contenus saisis.** Interdiction de saisir des données de santé (maladie, blessure, traitement, allergie, certificat médical) ou des informations sur les opinions, la religion, l'origine ou la vie privée. Notes et comptes rendus factuels, objectifs, liés à la pratique ; toute personne concernée peut demander à les consulter. Coordonnées utilisées uniquement pour les besoins du club.
6. **Suspension.** Le club peut suspendre ou supprimer un compte (départ, fin de fonction, non-respect des conditions, risque pour la sécurité).
7. **Disponibilité.** Service gracieux, sans garantie de disponibilité permanente.
8. **Données personnelles.** Voir la politique de confidentialité.
9. **Droit applicable et contact.** Droit français. Contact : [À COMPLÉTER : adresse email de contact du club].
