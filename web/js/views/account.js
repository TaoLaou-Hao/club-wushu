// Mon compte : nom, mot de passe, rôle, déconnexion.
import { sb, unwrap } from '../supabaseClient.js';
import { h, field, toast, showError, button, badge } from '../dom.js';
import { go } from '../router.js';
import { beltDot } from './members.js';
import * as auth from '../auth.js';
import { viewAs } from '../preview.js';
import { ROLE_LABEL } from '../util.js';
import { pushConfigured, pushSupported, currentSubscription, enablePush, disablePush } from '../push.js';
import { isStandalone } from '../pwa.js';

export async function renderAccount(root) {
  const p = auth.state.profile;
  const name = h('input', { type: 'text', required: true, maxlength: 100, value: p.full_name || '', autocomplete: 'name' });
  const p1 = h('input', { type: 'password', required: true, minlength: 10, maxlength: 200, autocomplete: 'new-password' });
  const p2 = h('input', { type: 'password', required: true, minlength: 10, maxlength: 200, autocomplete: 'new-password' });
  const pwMsg = h('p', { class: 'form-error', role: 'alert', hidden: true });

  // Fiche pratiquant liée au compte (grades, présences)
  const practiceCard = h('div', { class: 'card' }, h('h2', {}, 'Ma fiche pratiquant'));
  try {
    const mine = await unwrap(sb.from('members').select('id,first_name,last_name,is_instructor').eq('profile_id', p.id).maybeSingle());
    if (mine) {
      const g = await unwrap(sb.from('member_grades').select('awarded_on,belt:belt_levels(name,color)').eq('member_id', mine.id)
        .order('awarded_on', { ascending: false }).limit(1));
      let teaches = [];
      if (mine.is_instructor) teaches = await unwrap(sb.from('course_instructors').select('course:courses(name)').eq('member_id', mine.id));
      practiceCard.append(
        mine.is_instructor ? h('p', {}, 'Vous êtes enseignant sur : ', teaches.length ? teaches.map((t) => t.course && t.course.name).filter(Boolean).join(', ') : 'aucun cours pour le moment', '.') : null,
        h('p', {}, 'Grade actuel : ', g.length ? [beltDot(g[0].belt), ' ', h('strong', {}, g[0].belt.name)] : 'aucun'),
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn btn-primary', href: '#/espace' }, 'Voir mon espace'),
          h('a', { class: 'btn', href: `#/membre/${mine.id}` }, 'Voir ma fiche (grades, présences)')));
    } else if (auth.isAdmin()) {
      practiceCard.append(
        h('p', { class: 'muted' }, 'Vous pratiquez aussi ? Créez votre fiche pour suivre vos grades et présences.'),
        button('Créer ma fiche pratiquant', async () => {
          const parts = (p.full_name || '').trim().split(/\s+/);
          const first = parts.shift() || 'Prénom';
          const last = parts.join(' ') || 'Nom';
          try {
            const row = await unwrap(sb.from('members').insert({ first_name: first.slice(0, 60), last_name: last.slice(0, 60), profile_id: p.id }).select('id').single());
            toast('Fiche créée.', 'success');
            go(`/membre/${row.id}`);
          } catch (e) { showError(e); }
        }, 'btn-primary'));
    } else {
      practiceCard.append(h('p', { class: 'muted' }, 'Aucune fiche pratiquant liée. Demandez à un administrateur de lier votre compte à votre fiche membre.'));
    }
  } catch (e) { practiceCard.append(h('p', { class: 'muted' }, 'Fiche indisponible.')); }

  // Notifications push : administrateur réel uniquement, clé VAPID renseignée
  let pushCard = null;
  if (auth.isRealAdmin() && !viewAs() && pushConfigured()) {
    pushCard = h('div', { class: 'card' }, h('h2', {}, 'Notifications'));
    const info = h('p', { class: 'muted' });
    const btn = h('button', { type: 'button', class: 'btn btn-primary' });
    let on = false;
    const refresh = async () => {
      try { on = !!(await currentSubscription()) && Notification.permission === 'granted'; } catch { on = false; }
      btn.textContent = on ? 'Désactiver les notifications' : 'Activer les notifications';
      btn.className = 'btn ' + (on ? '' : 'btn-primary');
    };
    if (!pushSupported()) {
      info.textContent = /iPhone|iPad/.test(navigator.userAgent) && !isStandalone()
        ? 'Sur iPhone, installez d’abord l’appli sur l’écran d’accueil (page « Installer l’appli »), puis rouvrez-la depuis l’icône.'
        : 'Ce navigateur ne gère pas les notifications.';
      pushCard.append(info);
    } else {
      info.textContent = 'Recevez une alerte pour les comptes à valider et les cours sans enseignant sur cet appareil.';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          if (on) { await disablePush(); toast('Notifications désactivées.', 'success'); }
          else { await enablePush(); toast('Notifications activées.', 'success'); }
        } catch (e) { showError(e); }
        btn.disabled = false;
        await refresh();
      });
      await refresh();
      pushCard.append(info, h('div', { class: 'btn-row' }, btn));
    }
  }

  root.append(
    h('h1', {}, 'Mon compte'),
    h('div', { class: 'card' },
      h('h2', {}, 'Informations'),
      h('dl', { class: 'kv' },
        h('dt', {}, 'Email'), h('dd', {}, auth.state.user.email || '—'),
        h('dt', {}, 'Rôle'), h('dd', {}, ROLE_LABEL[p.role])),
      h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            await unwrap(sb.from('profiles').update({ full_name: name.value.trim() }).eq('id', p.id));
            p.full_name = name.value.trim();
            toast('Nom mis à jour.', 'success');
            window.dispatchEvent(new Event('profile-updated'));
          } catch (err) { showError(err); }
        },
      }, field('Nom complet', name), h('button', { type: 'submit', class: 'btn btn-primary' }, 'Enregistrer le nom'))),
    practiceCard,
    ...(pushCard ? [pushCard] : []),
    h('div', { class: 'card' },
      h('h2', {}, 'Changer le mot de passe'),
      h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          pwMsg.hidden = true;
          try {
            if (p1.value.length < 10) throw new Error('Le mot de passe doit contenir au moins 10 caractères.');
            if (p1.value !== p2.value) throw new Error('Les deux mots de passe ne correspondent pas.');
            await auth.updatePassword(p1.value);
            p1.value = ''; p2.value = '';
            toast('Mot de passe modifié.', 'success');
          } catch (err) { pwMsg.textContent = err.message; pwMsg.hidden = false; }
        },
      }, field('Nouveau mot de passe', p1, '10 caractères minimum.'), field('Confirmer le mot de passe', p2), pwMsg,
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Changer le mot de passe'))),
    h('div', { class: 'card' },
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => auth.signOut().catch(showError) }, 'Déconnexion'),
        h('a', { class: 'btn btn-ghost', href: '#/confidentialite' }, 'Politique de confidentialité'))));
}
