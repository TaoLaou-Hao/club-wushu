// Calendrier : vue semaine / mois, filtres, génération des séances (admin).
import { sb, unwrap } from '../supabaseClient.js';
import { h, clear, button, field, selectEl, formModal, toast, showError, loading, emptyState, badge } from '../dom.js';
import { isAdmin } from '../auth.js';
import { toFillPanel } from './tofill.js';
import { fullName, iso, todayIso, parseDate, addDays, mondayOf, fmtDay, fmtMonth, hm, WEEKDAYS, STATUS_LABEL, downloadIcs } from '../util.js';

// Préférences de vue conservées en mémoire seulement (pas de localStorage).
const view = { mode: 'week', anchor: new Date(), course: '', mine: false };

export async function renderCalendar(root) {
  const [courses, myMemberId] = await Promise.all([
    unwrap(sb.from('courses').select('id,name').order('name')),
    sb.rpc('my_member_id').then(({ data, error }) => { if (error) throw error; return data || null; }),
  ]);
  const mineRows = myMemberId ? await unwrap(sb.from('course_instructors').select('course_id').eq('member_id', myMemberId)) : [];
  const myIds = mineRows.map((r) => r.course_id);

  const title = h('h1', { class: 'cal-title', 'aria-live': 'polite' });
  const body = h('div');
  const courseSel = selectEl([['', 'Tous les cours'], ...courses.map((c) => [c.id, c.name])], view.course, {
    onchange: () => { view.course = courseSel.value; load(); }, 'aria-label': 'Filtrer par cours',
  });
  const mineBtn = h('button', {
    type: 'button', class: 'chip' + (view.mine ? ' on' : ''), 'aria-pressed': String(view.mine),
    onclick: () => { view.mine = !view.mine; mineBtn.classList.toggle('on', view.mine); mineBtn.setAttribute('aria-pressed', String(view.mine)); load(); },
  }, 'Mes cours');
  const legend = h('div', { class: 'legend' },
    ...['planned', 'done', 'cancelled'].map((s) => h('span', { class: 'legend-item st-' + s }, STATUS_LABEL[s])));
  const modeBtn = (m, label) => h('button', {
    type: 'button', class: 'seg' + (view.mode === m ? ' active' : ''), 'aria-pressed': String(view.mode === m),
    onclick: () => { view.mode = m; syncSeg(); load(); },
  }, label);
  const segWeek = modeBtn('week', 'Semaine');
  const segMonth = modeBtn('month', 'Mois');
  function syncSeg() {
    [[segWeek, 'week'], [segMonth, 'month']].forEach(([b, m]) => {
      b.classList.toggle('active', view.mode === m);
      b.setAttribute('aria-pressed', String(view.mode === m));
    });
  }
  function shift(dir) {
    const a = view.anchor;
    view.anchor = view.mode === 'week' ? addDays(a, 7 * dir) : new Date(a.getFullYear(), a.getMonth() + dir, 1);
    load();
  }

  const tofill = await toFillPanel();
  const nextCard = await nextSessionCard(myIds);
  root.append(
    ...(nextCard ? [nextCard] : []),
    ...(tofill ? [tofill] : []),
    h('div', { class: 'cal-bar' },
      h('div', { class: 'cal-nav' },
        button('‹', () => shift(-1), 'btn-icon', { 'aria-label': 'Période précédente' }),
        title,
        button('›', () => shift(1), 'btn-icon', { 'aria-label': 'Période suivante' })),
      h('div', { class: 'cal-controls' },
        h('div', { class: 'seg-group', role: 'group', 'aria-label': 'Affichage' }, segWeek, segMonth),
        button('Aujourd’hui', () => { view.anchor = new Date(); load(); }, 'btn-sm'),
        moreMenu([
          ['Exporter vers mon agenda (.ics)', exportIcs],
          ...(isAdmin() ? [['Générer les séances…', () => generateModal(load)]] : []),
        ])),
      h('div', { class: 'cal-filters' },
        (courseSel.id = 'f-course', courseSel),
        myIds.length ? mineBtn : null)),
    legend,
    body);

  // Export : séances non annulées des 8 prochaines semaines, selon les filtres actifs
  async function exportIcs() {
    try {
      let q = sb.from('sessions')
        .select('id,date,start_time,end_time,status,course:courses(name,location)')
        .gte('date', todayIso()).lte('date', iso(addDays(new Date(), 56))).neq('status', 'cancelled')
        .order('date').order('start_time');
      if (view.course) q = q.eq('course_id', view.course);
      if (view.mine) q = q.in('course_id', myIds.length ? myIds : ['00000000-0000-0000-0000-000000000000']);
      const rows = await unwrap(q);
      if (!rows.length) { toast('Aucune séance à exporter.', 'info'); return; }
      downloadIcs(rows.map((s) => ({ uid: s.id, date: s.date, start: s.start_time, end: s.end_time, title: s.course ? s.course.name : 'Cours', location: s.course && s.course.location })), 'seances-club.ics');
      toast(`${rows.length} séance(s) exportée(s).`, 'success');
    } catch (e) { showError(e); }
  }

  let seq = 0;
  async function load() {
    const my = ++seq;
    const a = view.anchor;
    let from, to;
    if (view.mode === 'week') { from = mondayOf(a); to = addDays(from, 6); }
    else { from = mondayOf(new Date(a.getFullYear(), a.getMonth(), 1)); to = addDays(from, 41); }
    title.textContent = view.mode === 'week' ? weekLabel(from, to) : fmtMonth(a);
    legend.hidden = view.mode !== 'month';
    clear(body).appendChild(loading());
    try {
      let q = sb.from('sessions')
        .select('id,date,start_time,end_time,status,course_id,instructor_id,course:courses(name,location,level),instructor:members!sessions_instructor_id_fkey(id,first_name,last_name)')
        .gte('date', iso(from)).lte('date', iso(to))
        .order('date').order('start_time');
      if (view.course) q = q.eq('course_id', view.course);
      if (view.mine) q = q.in('course_id', myIds.length ? myIds : ['00000000-0000-0000-0000-000000000000']);
      const sessions = await unwrap(q);
      if (my !== seq) return;
      clear(body);
      if (!sessions.length) body.appendChild(emptyState('Aucune séance sur cette période.', isAdmin() ? button('Générer les séances', () => generateModal(load), 'btn-primary') : null));
      body.appendChild(view.mode === 'week' ? weekView(from, sessions) : monthView(from, a, sessions));
    } catch (e) {
      if (my !== seq) return;
      clear(body);
      showError(e);
      body.appendChild(emptyState('Impossible de charger les séances.'));
    }
  }
  await load();
}

// « 30 nov. – 6 déc. 2026 » (année une seule fois, mois une seule fois si identique).
function weekLabel(from, to) {
  const dm = (d, opts) => d.toLocaleDateString('fr-FR', opts);
  const sameMonth = from.getMonth() === to.getMonth();
  const sameYear = from.getFullYear() === to.getFullYear();
  const left = sameMonth ? String(from.getDate())
    : dm(from, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  return `${left} – ${dm(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

// Menu des actions rares (export, génération) : un toucher de plus, jamais pour une action fréquente.
function moreMenu(items) {
  const menu = h('details', { class: 'menu' },
    h('summary', { class: 'btn btn-sm btn-icon', 'aria-label': 'Autres actions' }, '⋯'),
    h('div', { class: 'menu-list', role: 'menu' },
      items.map(([label, fn]) => h('button', {
        type: 'button', class: 'menu-item', role: 'menuitem',
        onclick: () => { menu.open = false; fn(); },
      }, label))));
  const outside = (e) => {
    if (!menu.isConnected) { document.removeEventListener('click', outside); return; }
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  };
  document.addEventListener('click', outside);
  return menu;
}

// Carte « prochaine séance » : accès direct au pointage depuis l'accueil.
async function nextSessionCard(myIds) {
  try {
    let q = sb.from('sessions').select('id,date,start_time,end_time,course:courses(name,location)')
      .eq('status', 'planned').gte('date', todayIso()).order('date').order('start_time').limit(5);
    if (myIds.length) q = q.in('course_id', myIds);
    const rows = await unwrap(q);
    const now = new Date();
    const s = rows.find((r) => new Date(`${r.date}T${r.end_time}`) > now);
    if (!s) return null;
    const live = s.date === todayIso();
    return h('section', { class: 'card next-session', 'aria-label': 'Prochaine séance' },
      h('div', { class: 'next-main' },
        h('p', { class: 'next-kicker' }, myIds.length ? 'Ma prochaine séance' : 'Prochaine séance', live ? ' · aujourd’hui' : ''),
        h('h2', {}, s.course ? s.course.name : 'Cours'),
        h('p', { class: 'next-when' }, `${fmtDay(parseDate(s.date))} · ${hm(s.start_time)}–${hm(s.end_time)}`),
        s.course && s.course.location ? h('p', { class: 'muted small' }, s.course.location) : null),
      h('a', { class: 'btn btn-primary next-cta', href: `#/seance/${s.id}` }, live ? 'Pointer les présences' : 'Ouvrir la séance'));
  } catch (e) { return null; }
}

function groupByDate(sessions) {
  const map = new Map();
  for (const s of sessions) {
    if (!map.has(s.date)) map.set(s.date, []);
    map.get(s.date).push(s);
  }
  return map;
}

function sessionCard(s) {
  return h('a', { class: `sess st-${s.status}`, href: `#/seance/${s.id}` },
    h('span', { class: 'sess-top' },
      h('span', { class: 'sess-time' }, `${hm(s.start_time)}–${hm(s.end_time)}`),
      s.status !== 'planned' ? badge(STATUS_LABEL[s.status], 'st-' + s.status) : null),
    h('span', { class: 'sess-name' }, s.course ? s.course.name : 'Cours'),
    h('span', { class: 'sess-instr' + (s.instructor ? '' : ' none') }, s.instructor ? fullName(s.instructor) : 'Aucun intervenant'));
}

function weekView(monday, sessions) {
  const by = groupByDate(sessions);
  const today = todayIso();
  const grid = h('div', { class: 'week' });
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const key = iso(d);
    const list = by.get(key) || [];
    grid.appendChild(h('section', { class: 'day' + (key === today ? ' today' : '') + (list.length ? '' : ' empty-day'), 'aria-label': fmtDay(d) },
      h('h3', {}, fmtDay(d)),
      list.length ? list.map(sessionCard) : h('p', { class: 'muted small' }, 'Aucune séance')));
  }
  return grid;
}

function monthView(gridStart, anchor, sessions) {
  const by = groupByDate(sessions);
  const today = todayIso();
  const grid = h('div', { class: 'month', role: 'grid' });
  WEEKDAYS.forEach((w) => grid.appendChild(h('div', { class: 'mhead', role: 'columnheader' }, w.slice(0, 3) + '.')));
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    const key = iso(d);
    const list = by.get(key) || [];
    const other = d.getMonth() !== anchor.getMonth();
    grid.appendChild(h('div', { class: 'mcell' + (other ? ' other' : '') + (key === today ? ' today' : ''), role: 'gridcell' },
      h('button', {
        type: 'button', class: 'mday', 'aria-label': `${fmtDay(d)} : voir la semaine`,
        onclick: () => { view.anchor = d; view.mode = 'week'; window.dispatchEvent(new HashChangeEvent('hashchange')); },
      }, String(d.getDate())),
      list.map((s) => h('a', {
        class: `mentry st-${s.status}`, href: `#/seance/${s.id}`,
        title: `${hm(s.start_time)} ${s.course ? s.course.name : ''} – ${STATUS_LABEL[s.status]}`,
        'aria-label': `${hm(s.start_time)} ${s.course ? s.course.name : ''}, ${STATUS_LABEL[s.status]}`,
      }, h('span', { class: 'mt' }, hm(s.start_time)), ' ', h('span', { class: 'mname' }, s.course ? s.course.name : '')))));
  }
  return grid;
}

function generateModal(reload) {
  const from = h('input', { type: 'date', required: true, value: todayIso() });
  const to = h('input', { type: 'date', required: true, value: iso(addDays(new Date(), 84)) });
  formModal({
    title: 'Générer les séances',
    submitLabel: 'Générer',
    body: [
      h('p', { class: 'muted' }, 'Crée les séances manquantes des cours actifs sur la période (les séances existantes ne sont pas modifiées). 366 jours maximum.'),
      field('Du', from), field('Au', to),
    ],
    onSubmit: async () => {
      const { data, error } = await sb.rpc('generate_sessions', { p_from: from.value, p_to: to.value });
      if (error) throw error;
      toast(`${data} séance(s) créée(s).`, 'success');
      reload();
    },
  });
}
