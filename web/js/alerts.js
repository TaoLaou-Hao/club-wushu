// Bandeau d'alertes administrateur (comptes à valider, cours sans enseignant).
// Visible uniquement pour le rôle RÉEL admin, jamais en aperçu « Voir comme ».
import { sb } from './supabaseClient.js';
import { h, clear } from './dom.js';
import * as auth from './auth.js';
import { viewAs } from './preview.js';
import { hm, fmtShort } from './util.js';

const MIN_GAP = 5 * 60 * 1000;
let data = null;
let lastTry = 0;
let box = null;
let timer = null;

const eligible = () => auth.isRealAdmin() && !viewAs();

function paint() {
  if (!box) return;
  clear(box);
  const pending = data && Number(data.pending_count) > 0 ? Number(data.pending_count) : 0;
  const list = data && Array.isArray(data.unstaffed) ? data.unstaffed : [];
  if (!eligible() || (!pending && !list.length)) { box.hidden = true; return; }
  box.hidden = false;
  if (pending) {
    box.appendChild(h('p', {},
      h('a', { href: '#/admin' }, `${pending} compte${pending > 1 ? 's' : ''} à valider`)));
  }
  if (list.length) {
    const shown = list.slice(0, 3).map((u) => {
      const when = [u.date ? fmtShort(u.date) : '', u.start_time ? hm(u.start_time) : ''].filter(Boolean).join(' ');
      return `${u.course || 'Cours'}${when ? ' (' + when + ')' : ''}`;
    });
    const more = list.length > 3 ? ` et ${list.length - 3} autre${list.length - 3 > 1 ? 's' : ''}` : '';
    box.appendChild(h('p', {}, 'Cours sans enseignant : ', shown.join(', '), more, ' ',
      h('a', { href: '#/calendrier' }, 'Voir le calendrier')));
  }
}

async function load() {
  lastTry = Date.now();
  try {
    const { data: d, error } = await sb.rpc('admin_alerts');
    data = error ? null : d; // fonction absente ou refusée : silence
  } catch { data = null; }
  paint();
}

// Appelé à chaque construction de la coquille ; retourne l'élément du bandeau.
export function alertsBanner() {
  box = h('div', { class: 'admin-alerts', role: 'status', hidden: true });
  if (timer) clearInterval(timer);
  timer = null;
  if (!eligible()) { data = null; return box; }
  paint();
  timer = setInterval(() => { if (eligible() && !document.hidden) load(); }, MIN_GAP);
  return box;
}

// Appelé à chaque navigation : rafraîchit au plus toutes les 5 minutes.
export function refreshAlerts() {
  if (!box || !eligible()) return;
  if (Date.now() - lastTry >= MIN_GAP) load();
}
