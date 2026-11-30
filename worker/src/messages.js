// Construction des messages : uniquement compteurs et intitulés de cours (aucun nom de membre).
// `url` : ancre interne de la PWA, limitée par la liste blanche du service worker (web/sw.js :
// /^#\/(admin|calendrier)$/). `tag` : regroupe/remplace les notifications d'un même sujet
// côté navigateur ; le service worker le tronque à 60 caractères.
import { daysBetween } from './paris.js';

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
export const TAG_MAX = 60;
export const URL_PENDING = '#/admin';
export const URL_UNSTAFFED = '#/calendrier';

function hhmm(t) { return String(t ?? '').slice(0, 5); }

export function pendingMessage(count) {
  const n = Number(count);
  return {
    title: 'Club de wushu',
    body: n === 1 ? '1 compte à valider' : `${n} comptes à valider`,
    url: URL_PENDING,
    tag: 'pending',
  };
}

/** Tag d'une séance : unstaffed:<date>:<HH:MM>:<cours>, tronqué à TAG_MAX caractères. */
export function unstaffedTag(s) {
  // Coupe à TAG_MAX unités UTF-16 (comme le service worker) sans scinder un caractère.
  let out = '';
  for (const ch of `unstaffed:${s.date}:${hhmm(s.start_time)}:${s.course}`) {
    if (out.length + ch.length > TAG_MAX) break;
    out += ch;
  }
  return out;
}

/** s = { course, date:'AAAA-MM-JJ', start_time }, today = 'AAAA-MM-JJ' (Paris). */
export function unstaffedMessage(s, today) {
  const days = daysBetween(today, s.date);
  const [y, m, d] = String(s.date).split('-').map(Number);
  const jour = JOURS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const quand = days <= 0 ? "aujourd'hui" : days === 1 ? 'demain' : `dans ${days} jours`;
  return {
    title: 'Cours sans enseignant',
    body: `Cours sans enseignant ${quand} : ${s.course} ${jour} ${hhmm(s.start_time)}`,
    url: URL_UNSTAFFED,
    tag: unstaffedTag(s),
  };
}
