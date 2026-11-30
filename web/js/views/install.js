// Page « Installer l'appli » : tutoriel iPhone / Android, bouton d'installation, détection « déjà installée ».
import { h, clear, button, toast } from '../dom.js';
import { isStandalone, canPrompt, promptInstall } from '../pwa.js';

export async function renderInstall(root) {
  const status = h('div', { class: 'card' });
  const action = h('div', { class: 'btn-row' });

  function draw() {
    clear(status);
    clear(action);
    if (isStandalone()) {
      status.append(h('h2', {}, 'Appli déjà installée'),
        h('p', {}, 'Vous utilisez actuellement l’appli installée sur cet appareil. Rien d’autre à faire.'));
      return;
    }
    status.append(h('h2', {}, 'Ajouter l’appli sur votre téléphone'),
      h('p', {}, 'L’appli s’ouvre comme une application normale, en plein écran, depuis l’écran d’accueil. Aucun téléchargement depuis un store n’est nécessaire.'));
    if (canPrompt()) {
      status.append(action);
      action.append(button('Installer l’appli', async () => {
        const ok = await promptInstall();
        if (ok) toast('Installation lancée.', 'success');
        draw();
      }, 'btn-primary'));
    }
  }
  draw();
  window.addEventListener('pwa-installable', draw, { once: true });

  root.append(
    h('h1', {}, 'Installer l’appli'),
    status,
    h('div', { class: 'card' },
      h('h2', {}, 'iPhone (Safari uniquement)'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Ouvrez cette page dans Safari. Les autres navigateurs (Chrome, Firefox…) ne permettent pas l’installation sur iPhone.'),
        h('li', {}, 'Touchez le bouton Partager (le carré avec une flèche vers le haut), en bas de l’écran.'),
        h('li', {}, 'Faites défiler puis touchez « Sur l’écran d’accueil ».'),
        h('li', {}, 'Touchez « Ajouter » en haut à droite. L’icône apparaît sur votre écran d’accueil.')),
      h('p', { class: 'muted' }, 'Notifications : sur iPhone, elles ne fonctionnent qu’une fois l’appli installée et ouverte depuis l’écran d’accueil (iOS 16.4 ou plus récent).')),
    h('div', { class: 'card' },
      h('h2', {}, 'Android (Chrome)'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Ouvrez cette page dans Chrome.'),
        h('li', {}, 'Touchez le menu ⋮ (trois points) en haut à droite.'),
        h('li', {}, 'Touchez « Installer l’application » (ou « Ajouter à l’écran d’accueil »).'),
        h('li', {}, 'Confirmez avec « Installer ». L’icône apparaît dans vos applications.'))));
}
