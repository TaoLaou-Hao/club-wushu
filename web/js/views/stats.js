// Statistiques (enseignants et administrateurs) : résumé avec évolution, cours, membres,
// techniques, relances, export CSV. Navigation par onglets ; période en un toucher.
import { sb, unwrap } from '../supabaseClient.js';
import { h, clear, selectEl, showError, toast, loading, emptyState, moreMenu } from '../dom.js';
import { isAdmin } from '../auth.js';
import { iso, todayIso, addDays, parseDate, mondayOf, fmtShort, fullName, norm, downloadCsv } from '../util.js';

const PERIODS = [['28', '4 sem.'], ['91', '3 mois'], ['365', '12 mois']];
const PAGE = 1000;
const CHUNK = 200;
const LOOKBACK = 730; // 2 ans : permet de comparer 12 mois avec les 12 mois précédents
const SVGNS = 'http://www.w3.org/2000/svg';

// Préférences gardées en mémoire seulement (pas de stockage sur l'appareil).
const view = { period: '91', course: '', tab: 'summary', q: '' };

async function fetchAll(build) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const rows = await unwrap(build().range(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}
const chunks = (arr, n) => { const r = []; for (let i = 0; i < arr.length; i += n) r.push(arr.slice(i, i + n)); return r; };
const pct = (x) => `${Math.round(x * 100)} %`;
const dec = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

export async function renderStats(root) {
  root.append(h('h1', { class: 'page-title' }, 'Statistiques'), loading());
  let data;
  try { data = await loadData(); } catch (e) { clear(root); root.append(h('h1', { class: 'page-title' }, 'Statistiques')); showError(e); root.append(emptyState('Chargement impossible.')); return; }
  clear(root);
  if (view.course && !data.courses.some((c) => c.id === view.course)) view.course = '';

  const body = h('div', { role: 'tabpanel', id: 'stats-panel' });
  const tabsBar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Sections des statistiques' });
  const periodBtns = PERIODS.map(([v, l]) => h('button', {
    type: 'button', class: 'seg', 'aria-pressed': String(view.period === v),
    onclick: () => { view.period = v; draw(); },
  }, l));
  const courseSel = selectEl([['', isAdmin() ? 'Tous les cours' : 'Tous mes cours'], ...data.courses.map((c) => [c.id, c.name])], view.course,
    { 'aria-label': 'Cours', onchange: () => { view.course = courseSel.value; draw(); } });

  root.append(
    h('div', { class: 'row-between page-head' },
      h('h1', { class: 'page-title' }, 'Statistiques'),
      moreMenu([['Exporter les présences (CSV)', () => exportCsv(data)]])),
    h('div', { class: 'stats-filters' },
      h('div', { class: 'seg-group', role: 'group', 'aria-label': 'Période' }, ...periodBtns),
      courseSel),
    tabsBar,
    body);

  function draw() {
    periodBtns.forEach((b, i) => { const on = PERIODS[i][0] === view.period; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    const ctx = context(data);
    const tabs = [
      ['summary', 'Résumé'], ['courses', 'Cours'], ['members', 'Membres'], ['techniques', 'Techniques'],
      ['relance', 'À relancer', ctx.relance.length || null],
    ];
    clear(tabsBar);
    for (const [key, label, count] of tabs) {
      tabsBar.appendChild(h('button', {
        type: 'button', role: 'tab', class: 'tab' + (key === view.tab ? ' active' : ''), 'aria-selected': String(key === view.tab),
        'aria-controls': 'stats-panel', onclick: () => { view.tab = key; draw(); },
      }, label, count ? h('span', { class: 'tab-count' }, String(count)) : null));
    }
    const act = tabsBar.querySelector('.tab.active');
    if (act && act.scrollIntoView) requestAnimationFrame(() => act.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    clear(body);
    if (!ctx.cs.length) { body.appendChild(emptyState(isAdmin() ? 'Aucun cours.' : 'Vous n’enseignez aucun cours pour le moment.')); return; }
    body.appendChild(RENDER[view.tab](ctx, data, draw));
  }
  draw();
}

async function loadData() {
  const { data: myId, error: me } = await sb.rpc('my_member_id');
  if (me) throw me;
  let courses = await unwrap(sb.from('courses').select('id,name').order('name'));
  if (!isAdmin()) {
    const mine = myId ? await unwrap(sb.from('course_instructors').select('course_id').eq('member_id', myId)) : [];
    const ids = new Set(mine.map((r) => r.course_id));
    courses = courses.filter((c) => ids.has(c.id));
  }
  const courseIds = courses.map((c) => c.id);
  const empty = { courses, sessions: [], att: new Map(), enrolled: new Map(), techs: [], sTechs: new Map(), members: new Map() };
  if (!courseIds.length) return empty;

  const since = iso(addDays(new Date(), -LOOKBACK));
  const [sessions, cm, techs] = await Promise.all([
    fetchAll(() => sb.from('sessions').select('id,course_id,date').eq('status', 'done').gte('date', since).lte('date', todayIso()).in('course_id', courseIds).order('date').order('id')),
    fetchAll(() => sb.from('course_members').select('course_id,member:members(id,first_name,last_name,active,anonymized_at)').in('course_id', courseIds).order('course_id').order('member_id')),
    unwrap(sb.from('techniques').select('id,name,category').order('name')),
  ]);
  const enrolled = new Map();
  const members = new Map();
  for (const r of cm) {
    if (!r.member) continue;
    if (!enrolled.has(r.course_id)) enrolled.set(r.course_id, []);
    enrolled.get(r.course_id).push(r.member);
    members.set(r.member.id, r.member);
  }
  const att = new Map();
  const sTechs = new Map();
  for (const part of chunks(sessions.map((s) => s.id), CHUNK)) {
    const [a, t] = await Promise.all([
      fetchAll(() => sb.from('attendance').select('session_id,member_id,present,member:members(id,first_name,last_name,active,anonymized_at)').in('session_id', part).order('session_id').order('member_id')),
      fetchAll(() => sb.from('session_techniques').select('session_id,technique_id').in('session_id', part).order('session_id').order('technique_id')),
    ]);
    for (const r of a) {
      if (!att.has(r.session_id)) att.set(r.session_id, new Map());
      att.get(r.session_id).set(r.member_id, r.present === true);
      if (r.member) members.set(r.member.id, r.member);
    }
    for (const r of t) {
      if (!sTechs.has(r.session_id)) sTechs.set(r.session_id, []);
      sTechs.get(r.session_id).push(r.technique_id);
    }
  }
  return { courses, sessions, att, enrolled, techs, sTechs, members };
}

// Tout ce que les onglets affichent, calculé une fois par changement de filtre.
function context(data) {
  const cs = view.course ? data.courses.filter((c) => c.id === view.course) : data.courses;
  const ids = new Set(cs.map((c) => c.id));
  const days = Number(view.period);
  const from = iso(addDays(new Date(), -days));
  const prevFrom = iso(addDays(new Date(), -2 * days));
  const all = data.sessions.filter((s) => ids.has(s.course_id));
  const inPeriod = all.filter((s) => s.date >= from);
  const prev = all.filter((s) => s.date >= prevFrom && s.date < from);
  const presentIn = (s) => { const m = data.att.get(s.id); return m ? [...m.values()].filter(Boolean).length : 0; };
  const enrolCount = (cid) => (data.enrolled.get(cid) || []).filter((m) => m.active && !m.anonymized_at).length;
  const kpis = (list) => {
    const total = list.reduce((n, s) => n + presentIn(s), 0);
    let num = 0, den = 0;
    for (const s of list) { const e = enrolCount(s.course_id); if (e > 0) { num += Math.min(presentIn(s), e); den += e; } }
    const people = new Set();
    for (const s of list) for (const [mid, p] of data.att.get(s.id) || []) if (p) people.add(mid);
    return { sessions: list.length, total, avg: list.length ? total / list.length : 0, rate: den ? num / den : null, people: people.size };
  };
  // La période précédente n'est comparée que si les données la couvrent entièrement
  // (sinon, au démarrage de l'appli, on afficherait des « +900 % » trompeurs).
  const first = all.length ? all[0].date : null;
  const hasPrev = 2 * days <= LOOKBACK && first !== null && first <= iso(addDays(parseDate(prevFrom), 14));
  return {
    cs, ids, days, from, all, inPeriod, presentIn, enrolCount,
    now: kpis(inPeriod), before: hasPrev && prev.length ? kpis(prev) : null,
    relance: relanceRows(data, cs, all),
  };
}

// ---------------------------------------------------------------- Résumé
function summary(ctx, data) {
  const box = h('div');
  const { now, before, inPeriod } = ctx;
  if (!inPeriod.length) { box.append(emptyState('Aucune séance terminée sur cette période.')); return box; }
  const cmp = before ? `vs ${PERIODS.find((p) => p[0] === view.period)[1]} précédents` : null;
  box.append(h('div', { class: 'kpis' },
    kpi(String(now.sessions), 'Séances données', trend(now.sessions, before && before.sessions)),
    kpi(dec(now.avg), 'Présents par séance', trend(now.avg, before && before.avg)),
    kpi(now.rate === null ? '—' : pct(now.rate), 'Taux de présence', now.rate === null ? null : trend(now.rate, before && before.rate, true)),
    kpi(String(now.people), 'Pratiquants venus', trend(now.people, before && before.people))));
  if (cmp) box.append(h('p', { class: 'muted small kpi-note' }, `Flèches : évolution ${cmp}.`));

  box.append(card('Évolution', h('p', { class: 'muted small' }, 'Présents en moyenne par séance, ' + (ctx.days > 120 ? 'par mois.' : 'par semaine.')),
    evolutionChart(ctx)));

  // Meilleure séance et jour le plus suivi
  const best = inPeriod.reduce((b, s) => (ctx.presentIn(s) > (b ? ctx.presentIn(b) : -1) ? s : b), null);
  const cname = new Map(data.courses.map((c) => [c.id, c.name]));
  const byDow = new Map();
  for (const s of inPeriod) {
    const d = (parseDate(s.date).getDay() + 6) % 7;
    const o = byDow.get(d) || { n: 0, p: 0 }; o.n++; o.p += ctx.presentIn(s); byDow.set(d, o);
  }
  const DOW = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  const topDow = [...byDow.entries()].sort((a, b) => b[1].p / b[1].n - a[1].p / a[1].n)[0];
  box.append(h('div', { class: 'highlights' },
    best ? highlight('Séance la plus suivie', `${ctx.presentIn(best)} présents`, `${cname.get(best.course_id) || 'Cours'} · ${fmtShort(best.date)}`, `#/seance/${best.id}`) : null,
    topDow ? highlight('Jour le plus suivi', cap(DOW[topDow[0]]), `${dec(topDow[1].p / topDow[1].n)} présents en moyenne`) : null,
    ctx.relance.length ? highlight('À relancer', plural(ctx.relance.length, 'personne'), 'Voir l’onglet « À relancer »') : null));
  return box;
}

function trend(cur, prev, isRate = false) {
  if (prev === null || prev === undefined || prev === 0 && cur === 0) return null;
  let diff, label;
  if (isRate) { diff = Math.round((cur - prev) * 100); label = `${diff > 0 ? '+' : ''}${diff} pt`; }
  else if (prev === 0) { diff = 1; label = 'nouveau'; }
  else { diff = Math.round(((cur - prev) / prev) * 100); label = `${diff > 0 ? '+' : ''}${diff} %`; }
  const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const arrow = dir === 'up' ? '↑' : dir === 'down' ? '↓' : '→';
  return h('span', { class: `trend ${dir}`, 'aria-label': `Évolution : ${label}` }, `${arrow} ${label}`);
}

function evolutionChart(ctx) {
  // Regroupement : semaines (lundi) jusqu'à 3 mois, mois au-delà.
  const monthly = ctx.days > 120;
  const buckets = [];
  const end = new Date();
  if (monthly) {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(end.getFullYear(), end.getMonth() - i, 1);
      buckets.push({ key: iso(d).slice(0, 7), label: d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''), n: 0, p: 0 });
    }
  } else {
    const weeks = Math.ceil(ctx.days / 7);
    const m0 = mondayOf(end);
    for (let i = weeks - 1; i >= 0; i--) {
      const d = addDays(m0, -7 * i);
      buckets.push({ key: iso(d), label: `${d.getDate()}/${d.getMonth() + 1}`, n: 0, p: 0 });
    }
  }
  const index = new Map(buckets.map((b, i) => [b.key, i]));
  for (const s of ctx.all) {
    const k = monthly ? s.date.slice(0, 7) : iso(mondayOf(parseDate(s.date)));
    const i = index.get(k);
    if (i === undefined) continue;
    buckets[i].n++; buckets[i].p += ctx.presentIn(s);
  }
  const vals = buckets.map((b) => (b.n ? b.p / b.n : null));
  const max = Math.max(1, ...vals.filter((v) => v !== null));
  const W = 320, H = 150, top = 18, bottom = 22, gap = 4;
  const bw = (W - gap * (buckets.length - 1)) / buckets.length;
  const svg = document.createElementNS(SVGNS, 'svg');
  const set = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
  const mk = (tag, attrs, text) => { const el = set(document.createElementNS(SVGNS, tag), attrs); if (text !== undefined) el.textContent = text; return el; };
  set(svg, { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img',
    'aria-label': 'Présents en moyenne par séance : ' + buckets.map((b, i) => `${b.label} ${vals[i] === null ? 'aucune séance' : dec(vals[i])}`).join(', ') });
  svg.appendChild(mk('line', { x1: 0, x2: W, y1: H - bottom + 0.5, y2: H - bottom + 0.5, class: 'chart-axis' }));
  const every = buckets.length > 8 ? Math.ceil(buckets.length / 6) : 1;
  buckets.forEach((b, i) => {
    const x = i * (bw + gap);
    const v = vals[i];
    if (v !== null) {
      const bh = Math.max(2, ((H - top - bottom) * v) / max);
      const last = i === buckets.length - 1;
      svg.appendChild(mk('rect', { x, y: H - bottom - bh, width: bw, height: bh, rx: 3, class: 'chart-bar' + (last ? ' current' : '') },
      ));
      svg.lastChild.appendChild(mk('title', {}, `${b.label} : ${dec(v)} présents (${plural(b.n, 'séance')})`));
      if (buckets.length <= 13) svg.appendChild(mk('text', { x: x + bw / 2, y: H - bottom - bh - 4, class: 'chart-val' }, dec(v)));
    } else {
      svg.appendChild(mk('rect', { x, y: H - bottom - 2, width: bw, height: 2, class: 'chart-empty' }));
    }
    if (i % every === 0 || i === buckets.length - 1) svg.appendChild(mk('text', { x: x + bw / 2, y: H - 6, class: 'chart-lbl' }, b.label));
  });
  return svg;
}

// ---------------------------------------------------------------- Cours
function courses(ctx) {
  const box = h('div', { class: 'stat-cards' });
  let any = false;
  for (const c of ctx.cs) {
    const ss = ctx.inPeriod.filter((s) => s.course_id === c.id);
    const e = ctx.enrolCount(c.id);
    const tp = ss.reduce((n, s) => n + ctx.presentIn(s), 0);
    const rate = e && ss.length ? Math.min(1, tp / ss.length / e) : null;
    if (ss.length) any = true;
    box.append(h('section', { class: 'card stat-card' },
      h('div', { class: 'row-between' }, h('h2', {}, c.name), h('span', { class: 'big-rate' }, rate === null ? '—' : pct(rate))),
      rate !== null ? bar(rate, `Taux de présence ${pct(rate)}`) : null,
      h('div', { class: 'mini-stats' },
        mini(String(ss.length), plural(ss.length, 'séance').replace(/^\d+ /, '')),
        mini(ss.length ? dec(tp / ss.length) : '—', 'présents / séance'),
        mini(String(e), plural(e, 'inscrit').replace(/^\d+ /, '')))));
  }
  if (!any) box.prepend(emptyState('Aucune séance terminée sur cette période.'));
  return box;
}

// ---------------------------------------------------------------- Membres
function membersTab(ctx, data, redraw) {
  // Pour chaque personne : séances de ses cours sur la période (+ séances où elle a été pointée).
  const rows = new Map();
  const ensure = (m) => { if (!rows.has(m.id)) rows.set(m.id, { m, possible: 0, present: 0 }); return rows.get(m.id); };
  const enrolledBy = new Map();
  for (const c of ctx.cs) for (const m of data.enrolled.get(c.id) || []) {
    if (!m.active || m.anonymized_at) continue;
    if (!enrolledBy.has(c.id)) enrolledBy.set(c.id, new Set());
    enrolledBy.get(c.id).add(m.id);
  }
  for (const s of ctx.inPeriod) {
    const a = data.att.get(s.id) || new Map();
    const ids = new Set([...(enrolledBy.get(s.course_id) || []), ...a.keys()]);
    for (const id of ids) {
      const m = data.members.get(id);
      if (!m) continue;
      const r = ensure(m); r.possible++; if (a.get(id) === true) r.present++;
    }
  }
  const list = [...rows.values()].filter((r) => r.possible > 0)
    .sort((a, b) => b.present - a.present || b.present / b.possible - a.present / a.possible || nameOf(a.m).localeCompare(nameOf(b.m), 'fr'));
  if (!list.length) return emptyState('Aucune présence enregistrée sur cette période.');

  const ul = h('ol', { class: 'rank-list' });
  const search = h('input', { type: 'search', placeholder: 'Rechercher un membre', value: view.q, 'aria-label': 'Rechercher un membre',
    oninput: () => { view.q = search.value; fill(); } });
  function fill() {
    clear(ul);
    const q = norm(view.q.trim());
    list.forEach((r, i) => {
      if (q && !norm(nameOf(r.m)).includes(q)) return;
      const rate = r.present / r.possible;
      ul.appendChild(h('li', { class: 'rank-row' },
        h('span', { class: 'rank' + (i < 3 && r.present ? ' podium' : '') }, String(i + 1)),
        h('div', { class: 'rank-main' },
          h('div', { class: 'row-between' },
            r.m.anonymized_at ? h('span', {}, nameOf(r.m)) : h('a', { href: `#/membre/${r.m.id}` }, nameOf(r.m)),
            h('span', { class: 'rank-val' }, `${r.present}/${r.possible}`, h('span', { class: 'muted' }, ` · ${pct(rate)}`))),
          bar(rate, `${nameOf(r.m)} : ${pct(rate)} de présence`))));
    });
    if (!ul.children.length) ul.appendChild(h('li', { class: 'muted small' }, 'Aucun résultat.'));
  }
  fill();
  void redraw;
  return h('div', {}, h('p', { class: 'muted small' }, 'Présences sur les séances de ses cours pendant la période.'), search, ul);
}

// ---------------------------------------------------------------- Techniques
function techniquesTab(ctx, data) {
  const tc = new Map();
  for (const s of ctx.inPeriod) for (const t of new Set(data.sTechs.get(s.id) || [])) tc.set(t, (tc.get(t) || 0) + 1);
  const worked = data.techs.filter((t) => tc.has(t.id)).sort((a, b) => tc.get(b.id) - tc.get(a.id));
  const unworked = data.techs.filter((t) => !tc.has(t.id));
  const max = worked.length ? tc.get(worked[0].id) : 1;
  return h('div', {},
    card(`Travaillées (${worked.length})`,
      worked.length ? h('ul', { class: 'plain-list' }, worked.map((t) => h('li', {},
        h('div', { class: 'row-between' }, h('span', {}, t.name, t.category ? h('span', { class: 'muted small' }, ` · ${t.category}`) : null),
          h('span', { class: 'muted small' }, plural(tc.get(t.id), 'séance'))),
        bar(tc.get(t.id) / max, `${t.name} : ${plural(tc.get(t.id), 'séance')}`))))
        : emptyState('Aucune technique renseignée dans les comptes rendus de cette période.')),
    card(`Pas travaillées (${unworked.length})`,
      unworked.length ? h('div', { class: 'chips' }, unworked.map((t) => h('span', { class: 'chip-tag' }, t.name)))
        : h('p', { class: 'muted' }, 'Toutes les techniques ont été travaillées.')));
}

// ---------------------------------------------------------------- À relancer
function relanceRows(data, cs, sessions) {
  const since = iso(addDays(new Date(), -365));
  const today = parseDate(todayIso());
  const byCourse = new Map();
  for (const s of sessions) { if (s.date < since) continue; if (!byCourse.has(s.course_id)) byCourse.set(s.course_id, []); byCourse.get(s.course_id).push(s); }
  const people = new Map();
  for (const c of cs) for (const m of data.enrolled.get(c.id) || []) {
    if (!m.active || m.anonymized_at) continue;
    if (!people.has(m.id)) people.set(m.id, { m, cids: [] });
    people.get(m.id).cids.push(c.id);
  }
  const rows = [];
  for (const { m, cids } of people.values()) {
    const ss = cids.flatMap((cid) => byCourse.get(cid) || []).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    if (!ss.length) continue;
    let last = null, streak = 0, counting = true;
    for (const s of ss) {
      const p = (data.att.get(s.id) || new Map()).get(m.id) === true;
      if (p) { if (!last) last = s.date; counting = false; } else if (counting) streak++;
    }
    const days = last ? Math.round((today - parseDate(last)) / 86400000) : Infinity;
    if (days > 21 || streak >= 3) rows.push({ m, last, streak, days });
  }
  return rows.sort((a, b) => (b.days === a.days ? b.streak - a.streak : b.days - a.days));
}
function relance(ctx) {
  if (!ctx.relance.length) return emptyState('Personne à relancer : tout le monde vient régulièrement.');
  return h('div', {},
    h('p', { class: 'muted small' }, 'Dernière présence il y a plus de 21 jours, ou 3 absences d’affilée (sur 12 mois, quelle que soit la période choisie).'),
    h('ul', { class: 'relance-list' }, ctx.relance.map((r) => h('li', { class: 'relance-row' },
      h('a', { href: `#/membre/${r.m.id}` }, fullName(r.m)),
      h('span', { class: 'relance-meta' },
        h('span', { class: 'pill' }, r.last ? `vu il y a ${r.days} j` : 'jamais venu'),
        r.streak ? h('span', { class: 'muted small' }, ` ${plural(r.streak, 'absence')} d’affilée`) : null)))));
}

const RENDER = { summary, courses, members: membersTab, techniques: techniquesTab, relance };

// ---------------------------------------------------------------- Éléments
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nameOf = (m) => (m.anonymized_at ? 'Membre anonymisé' : fullName(m));
const card = (title, ...content) => h('section', { class: 'card' }, h('h2', {}, title), ...content);
const kpi = (v, l, t) => h('div', { class: 'kpi' }, h('span', { class: 'kpi-l' }, l), h('strong', { class: 'kpi-v' }, v), t || h('span', { class: 'trend none' }, ' '));
const mini = (v, l) => h('div', { class: 'mini' }, h('strong', {}, v), h('span', {}, l));
function highlight(label, value, sub, href) {
  const inner = [h('span', { class: 'hl-label' }, label), h('strong', { class: 'hl-value' }, value), h('span', { class: 'hl-sub' }, sub)];
  return href ? h('a', { class: 'highlight', href }, ...inner) : h('div', { class: 'highlight' }, ...inner);
}
function bar(value, label) {
  return h('div', { class: 'stat-bar', role: 'img', 'aria-label': label },
    h('span', { style: { width: `${Math.max(0, Math.min(100, Math.round(value * 100)))}%` } }));
}

function exportCsv(data) {
  const ctx = context(data);
  if (!ctx.inPeriod.length) { toast('Aucune séance à exporter sur cette période.', 'info'); return; }
  const cname = new Map(data.courses.map((c) => [c.id, c.name]));
  const rows = [['Date', 'Cours', 'Nom', 'Prénom', 'Présent']];
  for (const s of ctx.inPeriod) {
    const a = data.att.get(s.id) || new Map();
    const ids = new Set(a.keys());
    for (const m of data.enrolled.get(s.course_id) || []) if (m.active && !m.anonymized_at) ids.add(m.id);
    const list = [...ids].map((id) => data.members.get(id)).filter(Boolean)
      .sort((x, y) => x.last_name.localeCompare(y.last_name, 'fr') || x.first_name.localeCompare(y.first_name, 'fr'));
    for (const m of list) rows.push([s.date, cname.get(s.course_id) || '', m.last_name, m.first_name, a.get(m.id) === true ? 'oui' : 'non']);
  }
  downloadCsv(rows, `presences-${todayIso()}.csv`);
  toast('Export téléchargé.', 'success');
}
