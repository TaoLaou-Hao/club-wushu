// Point d'entrée : état d'authentification, coquille de l'application, routage.
import { sb, configured, libraryLoaded } from './supabaseClient.js';
import { h, clear, loading, showError, toast, badge } from './dom.js';
import { ROLE_LABEL, errMsg as errText } from './util.js';
import * as auth from './auth.js';
import * as router from './router.js';
import { setupScreen, loginScreen, recoveryScreen, pendingScreen, errorScreen, publicStandalone } from './views/authviews.js';
import { privacyContent } from './views/privacy.js';
import { LEGAL_PAGES, legalFooter } from './views/legal.js';
import { renderCalendar } from './views/calendar.js';
import { renderSession } from './views/session.js';
import { renderCourses } from './views/courses.js';
import { renderMembers } from './views/members.js';
import { renderMember } from './views/member.js';
import { renderAdmin } from './views/admin.js';
import { renderAccount } from './views/account.js';
import { renderSpace } from './views/space.js';
import { renderStats } from './views/stats.js';
import { openViewAsPicker } from './views/viewas.js';
import { renderInstall } from './views/install.js';
import { alertsBanner, refreshAlerts } from './alerts.js';
import { registerServiceWorker, isStandalone } from './pwa.js';
import * as preview from './preview.js';

const root = document.getElementById('app');
let viewBox = null;
let navEl = null;
let booted = false; // vrai après le premier rendu d'authentification

// ----- Routes -----
router.register('/calendrier', renderCalendar, { staff: true });
router.register('/seance/:id', renderSession, { staff: true });
router.register('/cours', renderCourses, { staff: true });
router.register('/membres', renderMembers, { staff: true });
router.register('/membre/:id', renderMember, { staff: true });
router.register('/stats', renderStats, { staff: true });
router.register('/admin', renderAdmin, { admin: true });
router.register('/espace', renderSpace);
router.register('/compte', renderAccount);
router.register('/installer', renderInstall);
router.register('/confidentialite', (el) => { el.appendChild(h('div', { class: 'card' }, privacyContent())); });
for (const [path, [, content]] of Object.entries(LEGAL_PAGES)) {
  router.register(path, (el) => { el.appendChild(h('div', { class: 'card' }, content())); });
}

// ----- Rendu global -----
function render() {
  clear(root);
  viewBox = null;
  if (!configured || !sb) { root.appendChild(setupScreen(!libraryLoaded)); return; }
  if (auth.state.recovery) {
    root.appendChild(recoveryScreen(finishRecovery));
    return;
  }
  if (!auth.state.user) {
    auth.stopIdle();
    root.appendChild(publicStandalone(router.currentPath()) || loginScreen());
    return;
  }
  if (!auth.state.profile) {
    root.appendChild(errorScreen('Profil introuvable. Déconnectez-vous puis reconnectez-vous.', logout));
    return;
  }
  if (auth.state.profile.role === 'pending') {
    root.appendChild(publicStandalone(router.currentPath()) || pendingScreen(refreshProfile, logout));
    return;
  }
  if (!auth.isRealAdmin()) preview.reset();
  buildShell();
  routeView();
}

// Libellés courts pour la barre du bas mobile (le libellé complet reste lu par les lecteurs d'écran).
const SHORT = { '/stats': 'Stats' };

function buildShell() {
  const p = auth.state.profile;
  const links = auth.isStaff() ? [
    ['/calendrier', 'Calendrier'],
    ['/cours', 'Cours'],
    ['/membres', 'Membres'],
    ['/stats', 'Statistiques'],
    ...(auth.isAdmin() ? [['/admin', 'Admin']] : []),
    ['/espace', 'Mon espace', true],
    ['/compte', 'Mon compte', true],
    ['/installer', 'Installer l’appli', true],
  ] : [
    ['/espace', 'Mon espace'],
    ['/compte', 'Mon compte'],
    ['/installer', 'Installer l’appli', true],
  ];
  // Déjà installée : le lien d'installation n'a plus d'utilité dans le menu
  if (isStandalone()) { const i = links.findIndex((l) => l[0] === '/installer'); if (i >= 0) links.splice(i, 1); }
  const firstSecondary = links.findIndex((l) => l[2]);
  const v = preview.viewAs();
  const role = auth.role();
  const toggle = h('button', {
    type: 'button', class: 'nav-toggle', 'aria-expanded': 'false',
    onclick: () => {
      const open = navEl.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    },
  }, 'Plus');
  navEl = h('nav', { id: 'main-nav', class: 'nav', 'aria-label': 'Navigation principale' },
    links.map(([path, label, secondary], i) => h('a', { href: '#' + path, dataset: { path }, class: (secondary ? 'nav-secondary' : '') + (i === firstSecondary ? ' nav-sep' : '') },
      SHORT[path] ? [h('span', { class: 'nav-long' }, label), h('span', { class: 'nav-short', 'aria-hidden': 'true' }, SHORT[path])] : label)),
    auth.isRealAdmin() && !v ? h('button', { type: 'button', class: 'nav-logout', onclick: () => openViewAsPicker() }, 'Voir comme…') : null,
    h('button', { type: 'button', class: 'nav-logout', onclick: logout }, 'Déconnexion'),
    toggle);
  viewBox = h('main', { id: 'view', class: 'view', tabindex: '-1' });
  root.append(
    h('button', { type: 'button', class: 'skip-link', onclick: () => { viewBox.focus(); } }, 'Aller au contenu'),
    h('header', { class: 'topbar' },
      h('a', { class: 'brand', href: auth.isStaff() ? '#/calendrier' : '#/espace' }, 'Club Wushu', h('span', { class: 'brand-sub' }, ' – Section technique')),
      h('span', { class: 'who' }, h('span', { class: 'who-name' }, v ? v.name : (p.full_name || 'Utilisateur')), ' ',
        badge(ROLE_LABEL[role] || role, role === 'admin' ? 'badge-admin' : 'badge-teacher')),
      navEl),
    v ? h('div', { class: 'preview-bar', role: 'status' },
      h('span', {}, `Aperçu : vous voyez l’appli comme ${v.name} (${ROLE_LABEL[v.role]}). Lecture seule, aucune modification possible.`),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { preview.exit(); router.go('/calendrier'); } }, 'Quitter l’aperçu')) : '',
    alertsBanner(),
    viewBox,
    legalFooter());
  syncTopbarHeight();
}

function syncTopbarHeight() {
  const tb = document.querySelector('.topbar');
  if (tb) document.documentElement.style.setProperty('--topbar-h', tb.offsetHeight + 'px');
}
window.addEventListener('resize', syncTopbarHeight);

async function routeView() {
  if (!viewBox) return;
  const path = router.currentPath();
  const t = router.nextToken();
  const home = auth.isStaff() ? '/calendrier' : '/espace';
  const hit = router.resolve(path === '/' ? home : path);
  if (!hit) { router.go(home); return; }
  if ((hit.route.opts.admin && !auth.isAdmin()) || (hit.route.opts.staff && !auth.isStaff())) { router.go(home); return; }
  const base = '/' + (path.split('/')[1] || home.slice(1));
  navEl.classList.remove('open');
  const tg = navEl.querySelector('.nav-toggle'); if (tg) tg.setAttribute('aria-expanded', 'false');
  refreshAlerts();
  navEl.querySelectorAll('a').forEach((a) => {
    if (a.dataset.path === base || (base === '/seance' && a.dataset.path === '/calendrier') || (base === '/membre' && a.dataset.path === '/membres')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const container = h('div');
  clear(viewBox).appendChild(loading());
  try {
    await hit.route.handler(container, hit.params, { isStale: () => !router.isCurrent(t) });
    if (!router.isCurrent(t)) return;
    clear(viewBox).appendChild(container);
    window.scrollTo(0, 0);
    const h1 = container.querySelector('h1');
    document.title = (h1 && h1.textContent.trim() ? h1.textContent.trim() + ' – ' : '') + 'Club Wushu';
    viewBox.focus({ preventScroll: true });
  } catch (e) {
    if (!router.isCurrent(t)) return;
    clear(viewBox).appendChild(h('div', { class: 'card' }, h('p', { class: 'form-error', role: 'alert' }, 'Chargement impossible : ' + errText(e))));
  }
}

window.addEventListener('profile-updated', () => render());
window.addEventListener('hashchange', () => {
  if (!configured || !sb) return;
  if (auth.state.user && auth.state.profile && auth.state.profile.role !== 'pending' && !auth.state.recovery) routeView();
  else if (!auth.state.user || (auth.state.profile && auth.state.profile.role === 'pending')) render(); // bascule écran <-> pages publiques (confidentialité, mentions légales…)
});

// ----- Session -----
async function logout() {
  try { await auth.signOut(); } catch (e) { showError(e); }
}

async function finishRecovery() {
  auth.state.recovery = false;
  try {
    if (!auth.state.profile && auth.state.user) await auth.loadProfile();
    auth.startIdle(() => { logout(); });
  } catch (e) { showError(e); }
  render();
}

async function refreshProfile() {
  try { await auth.loadProfile(); render(); } catch (e) { showError(e); }
}

// Appelé à chaque changement d'état d'authentification (hors TOKEN_REFRESHED, sans re-rendu inutile).
async function sync(event, session) {
  if (event === 'PASSWORD_RECOVERY') {
    auth.state.recovery = true;
    auth.state.user = session ? session.user : null;
    render();
    return;
  }
  const newId = session && session.user ? session.user.id : null;
  const oldId = auth.state.user ? auth.state.user.id : null;
  if (booted && newId === oldId && event !== 'SIGNED_OUT') { if (session) auth.state.user = session.user; return; }
  booted = true;
  auth.state.user = session ? session.user : null;
  auth.state.profile = null;
  if (!newId) { auth.state.recovery = false; render(); return; }
  try {
    await auth.loadProfile();
    if (event === 'SIGNED_IN' && !oldId) auth.markActive();
    auth.startIdle(() => { logout(); });
  } catch (e) {
    showError(e);
  }
  render();
}

async function boot() {
  if (!configured || !sb) { render(); return; }
  sb.auth.onAuthStateChange((event, session) => {
    // setTimeout : évite d'appeler Supabase à l'intérieur du callback (risque de blocage)
    setTimeout(() => sync(event, session), 0);
  });
  // Erreur éventuelle renvoyée par le fournisseur OAuth
  const q = new URLSearchParams(location.search);
  if (q.get('error_description') || q.get('error')) {
    auth.state.notice = 'Connexion impossible. Réessayez ou utilisez votre email.';
    history.replaceState(null, '', location.pathname + location.hash);
  }
  try {
    const { data } = await sb.auth.getSession();
    if (location.search.includes('code=')) history.replaceState(null, '', location.pathname + location.hash);
    await sync('INITIAL_SESSION', data.session);
  } catch (e) {
    render();
  }
}
boot();
registerServiceWorker();
