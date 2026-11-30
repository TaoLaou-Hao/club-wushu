// Politique de confidentialité (texte statique, RGPD art. 12 à 14).
// Version remise aux adhérents : docs/MENTION_INFORMATION.md (garder les deux cohérentes).
import { h } from '../dom.js';
import { EDITOR, LAST_UPDATE } from './legal.js';

export function privacyContent() {
  const sec = (title, ...body) => h('section', {}, h('h2', {}, title), ...body);
  const ul = (...items) => h('ul', {}, items.map((i) => h('li', {}, i)));
  return h('article', { class: 'prose' },
    h('h1', {}, 'Politique de confidentialité'),
    h('p', { class: 'muted' }, 'Club Wushu – Section technique. Cette notice explique comment vos données et celles des adhérents sont traitées.'),
    sec('Responsable du traitement',
      h('p', {}, EDITOR.name + ', ' + EDITOR.seat + '. Contact pour toute question sur vos données : ' + EDITOR.email + '.'),
      h('p', {}, 'Délégué à la protection des données : le club n’en a pas désigné, cette désignation n’étant pas obligatoire pour son activité [À VALIDER par le bureau]. Les demandes sont traitées par le bureau à l’adresse ci-dessus.')),
    sec('Finalités',
      ul(
        'Organisation des cours et des séances.',
        'Suivi des présences (sécurité des pratiquants et assiduité).',
        'Suivi des grades et comptes rendus de séance.',
        'Information des pratiquants sur leur planning et leur progression, et réponses « Je viens / Je ne viens pas » aux séances.',
        'Contact des pratiquants et de leur personne à prévenir en cas de besoin lié à la pratique.',
        'Sécurité de l’application (journal des accès et des modifications).',
        'Rappels envoyés aux administrateurs qui les activent (comptes en attente, cours sans enseignant), sans aucune donnée de membre.'),
      h('p', {}, 'Aucune publicité, aucune revente, aucun profilage. Aucune décision n’est prise de façon automatisée.')),
    sec('Base légale',
      ul(
        'Exécution de l’adhésion au club : organisation des cours, présences, grades, coordonnées.',
        'Intérêt vital : contact d’urgence.',
        'Intérêt légitime du club : sécurité de l’application, rappels aux administrateurs.',
        'Obligation légale : réponse à vos demandes d’exercice de droits.')),
    sec('Données traitées',
      h('p', {}, 'Nom, prénom, année de naissance ; coordonnées (email, téléphone, contact d’urgence, numéro de licence) stockées sous forme chiffrée ; présences, grades, réponses aux séances ; pour les comptes : email, nom affiché, rôle, date de dernière connexion. Aucune donnée de santé ne doit être saisie.')),
    sec('Destinataires',
      h('p', {}, 'Les enseignants (pour leurs cours) et les administrateurs de la section uniquement. Chaque consultation des coordonnées est enregistrée dans un journal.'),
      h('p', {}, 'Si vous avez un compte relié à votre fiche, vous voyez vos propres données dans « Mon espace » (jamais celles des autres pratiquants, ni les notes internes des enseignants).')),
    sec('Prestataires (sous-traitants) et hébergement',
      ul(
        'Supabase, Inc. : base de données, authentification et coffre de clés. Données stockées dans l’Union européenne (Francfort, Allemagne), sur l’infrastructure d’Amazon Web Services.',
        'GitHub, Inc. (Microsoft) : publication du site. Le site ne contient aucune donnée de membre ; GitHub traite les données techniques de connexion des visiteurs (adresse IP).',
        'Cloudflare, Inc. : envoi des rappels aux administrateurs abonnés. Ne traite que les abonnements aux notifications de ces administrateurs.',
        'Services de notification des navigateurs (Apple, Google ou Mozilla selon l’appareil) : acheminent les rappels chiffrés aux administrateurs abonnés.',
        'Google : seulement si vous choisissez « Continuer avec Google » (email et nom).')),
    sec('Transferts hors de l’Union européenne',
      h('p', {}, 'Ces prestataires sont des sociétés américaines. Même lorsque les données sont stockées dans l’Union européenne, leurs équipes de support ou leurs propres sous-traitants peuvent y accéder depuis l’extérieur de l’Union. Ces transferts sont encadrés par le cadre de protection des données UE–États-Unis (Data Privacy Framework) et/ou par les clauses contractuelles types de la Commission européenne, selon le prestataire. Vous pouvez obtenir une copie de ces garanties auprès du club.')),
    sec('Durée de conservation',
      ul(
        'Fiche d’adhérent, présences et grades : durée de l’adhésion, puis 3 ans après le départ ; la fiche est ensuite anonymisée (nom, coordonnées et année de naissance effacés).',
        'Journal de sécurité : 1 an.',
        'Abonnements aux notifications des administrateurs : jusqu’à leur désactivation, 400 jours au plus.',
        'Sauvegardes : une donnée effacée peut subsister dans une sauvegarde jusqu’à sa destruction [À COMPLÉTER : durée maximale].')),
    sec('Vos droits',
      h('p', {}, 'Vous disposez des droits d’accès, de rectification, d’effacement, d’opposition, de limitation et de portabilité. Depuis « Mon espace », vous pouvez télécharger vos données et corriger vos coordonnées. Pour les autres demandes, écrivez à ' + EDITOR.email + ' ; réponse sous un mois.'),
      h('p', {}, 'Vous pouvez aussi introduire une réclamation auprès de la CNIL (Commission nationale de l’informatique et des libertés) : www.cnil.fr.')),
    sec('Mineurs',
      h('p', {}, 'Pour un pratiquant mineur, l’adhésion est conclue par son représentant légal, qui reçoit cette information et peut exercer les droits à sa place. Un pratiquant de moins de 15 ans n’utilise l’application qu’avec l’accord de son représentant légal [À VALIDER par le bureau].')),
    sec('Stockage sur votre appareil',
      h('p', {}, 'L’application ne dépose aucun cookie ni traceur publicitaire. Le détail de ce qui est enregistré dans votre navigateur figure sur la page ', h('a', { href: '#/stockage' }, 'Stockage sur votre appareil'), '.')),
    h('p', { class: 'muted small' }, 'Dernière mise à jour : ' + LAST_UPDATE + '.'));
}
