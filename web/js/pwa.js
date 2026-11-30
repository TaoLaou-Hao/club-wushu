// PWA : enregistrement du service worker, détection d'installation, mise à jour discrète.
import { h, button } from './dom.js';

let updateBar = null;
let reloading = false;
let hadController = false;
let userAskedReload = false;
let deferredPrompt = null;

export const isStandalone = () =>
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;

export const canPrompt = () => !!deferredPrompt;

// Affiche l'invite d'installation native (Chrome/Android) ; retourne true si acceptée.
export async function promptInstall() {
  if (!deferredPrompt) return false;
  const ev = deferredPrompt;
  deferredPrompt = null;
  try {
    await ev.prompt();
    const choice = await ev.userChoice;
    return !!choice && choice.outcome === 'accepted';
  } catch { return false; }
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  window.dispatchEvent(new Event('pwa-installable'));
});
window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  window.dispatchEvent(new Event('pwa-installable'));
});

function showUpdate(worker) {
  if (updateBar) return;
  updateBar = h('div', { class: 'update-bar', role: 'status' },
    h('span', {}, 'Nouvelle version disponible.'),
    button('Recharger', () => { userAskedReload = true; worker.postMessage({ type: 'SKIP_WAITING' }); }, 'btn-sm btn-primary'),
    button('Plus tard', () => { updateBar.remove(); }, 'btn-sm btn-ghost'));
  document.body.appendChild(updateBar);
}

function onNavigateMessage(event) {
  const d = event.data;
  if (d && d.type === 'navigate' && /^#\/(admin|calendrier)$/.test(d.hash || '')) location.hash = d.hash;
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const start = async () => {
    try {
      hadController = !!navigator.serviceWorker.controller;
      const reg = await navigator.serviceWorker.register('sw.js'); // relatif : fonctionne sous /club-wushu/
      navigator.serviceWorker.addEventListener('message', onNavigateMessage);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading || !hadController || !userAskedReload) return;
        reloading = true;
        location.reload();
      });
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
        });
      });
    } catch { /* service worker indisponible : l'appli fonctionne sans */ }
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
