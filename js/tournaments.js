/* My tournaments, tournament archive, single matches, creating and joining. */
(function (root) {
'use strict';
const CV = root.CV, { $, h, toast, cloud, accountButton, pageUrl } = CV.app;
const { openBox, field, input, act, rulesForm } = CV.ui;
const link = tid => 'tournament.html?t=' + encodeURIComponent(tid);
let user = null, items = [], show = 'active';

function once(path) {
  return new Promise((resolve, reject) => {
    let stop = null, got = false;
    stop = cloud.watch(path, value => { got = true; resolve(value); if (stop) stop(); }, reject);
    if (got) stop();
  });
}

function draw() {
  const text = $('search').value.trim().toLowerCase();
  document.querySelectorAll('[data-show]').forEach(b => { b.className = b.dataset.show === show ? 'on' : ''; });
  const group = item => item.info.kind === 'single' ? 'single' : ['completed', 'archived'].includes(item.info.status) ? 'archive' : 'active';
  const found = items.filter(item => group(item) === show && [item.info.name, item.info.ground, item.info.championName, ...item.teams].join(' ').toLowerCase().includes(text));
  $('list').replaceChildren(...(found.length ? found.map(item => {
    if (show === 'single') return h('div', { class: 'card' }, h('strong', {}, item.info.name),
      Object.entries(item.matches).map(([mid, m]) => h('div', {},
        h('div', {}, m.live ? [m.live.a, m.live.b].filter(Boolean).join('  |  ') : 'Not started'),
        h('div', { class: 'small dim' }, new Date(m.info.date).toLocaleDateString()),
        h('div', { class: 'row', style: 'margin-top:8px' }, h('a', { class: 'btn', href: pageUrl('match.html', item.tid, mid) }, 'Scorecard'),
          h('button', { class: 'danger', onclick: () => remove(item) }, 'Delete')))));
    return h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('strong', {}, (item.info.emoji || '🏆') + ' ' + item.info.name), h('span', { class: 'tag ' + item.info.status }, item.info.status)),
      h('p', { class: 'small dim' }, item.teams.length + ' teams · ' + item.fixtures + ' matches' + (item.info.startDate ? ' · ' + item.info.startDate : '')),
      item.info.championName && h('p', {}, '🏆 ' + item.info.championName + (item.info.runnerUpName ? ' beat ' + item.info.runnerUpName : '')),
      h('a', { class: 'btn main', href: link(item.tid) }, 'View tournament'));
  }) : [h('p', { class: 'dim' }, user ? 'Nothing here yet.' : 'Sign in to see your tournaments.')]));
}

function remove(item) {
  if (!confirm('Permanently delete "' + item.info.name + '" and its scorecard?')) return;
  act(async () => { await cloud.deleteTournament(item.tid); await load(); }, 'Deleted');
}

async function load() {
  items = [];
  if (user) {
    const ids = await cloud.myTournaments();
    const all = await Promise.all(ids.map(async tid => {
      try {
        const t = await cloud.readTournament(tid);
        return t && {
          tid, info: t.info, teams: Object.values(t.teams || {}).map(x => x.name), fixtures: Object.keys(t.fixtures || {}).length,
          matches: t.info.kind === 'single' ? await once('matches/' + tid) || {} : {}
        };
      } catch (err) { return null; }
    }));
    items = all.filter(Boolean).sort((a, b) => (b.info.createdAt || 0) - (a.info.createdAt || 0));
  }
  draw();
}

function createForm() {
  if (!user) return toast('Sign in with Google first', true);
  const name = input('', { maxLength: 80 }), description = h('textarea', { maxLength: 500 }), ground = input('', { maxLength: 60 });
  const start = input('', { type: 'date' }), end = input('', { type: 'date' }), ball = input('Tennis', { maxLength: 30 });
  const picker = CV.ui.emojiPicker('⭐'), isPublic = CV.ui.check('Anyone with the link can watch', true), rules = rulesForm();
  openBox('Create tournament', field('Tournament name', name), picker.node, field('Description (optional)', description),
    h('div', { class: 'two' }, field('Start date', start), field('End date', end), field('Ground', ground), field('Ball type', ball)),
    isPublic.node, h('h3', {}, 'Match rules'), rules.nodes,
    h('button', { class: 'main', style: 'width:100%', onclick: () => act(async () => {
      if (!name.value.trim()) throw new Error('Enter a tournament name');
      if (start.value && end.value && end.value < start.value) throw new Error('The end date is before the start date');
      const { tid } = await cloud.createTournament({
        name: name.value.trim(), kind: 'tournament', emoji: picker.value, description: description.value.trim(), ground: ground.value.trim(),
        startDate: start.value, endDate: end.value, ballType: ball.value.trim(), visibility: isPublic.value ? 'public' : 'private', rules: rules.read()
      });
      location.href = link(tid) + '#manage';
    }) }, 'Create tournament'));
}

$('create').onclick = createForm;
$('search').oninput = draw;
document.querySelectorAll('[data-show]').forEach(b => { b.onclick = () => { show = b.dataset.show; draw(); }; });
$('join').onsubmit = event => { event.preventDefault(); location.href = 'join.html?c=' + encodeURIComponent($('code').value.trim().toUpperCase()); };
accountButton($('account'), current => { user = current; load().catch(err => toast(err.message, true)); });
draw();
})(globalThis);
