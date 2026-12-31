/* Home page: the latest match on the scoreboard, then tournaments and results. */
(function (root) {
'use strict';
const CV = root.CV, { $, h, tiles, toast, cloud, store, accountButton, pageUrl } = CV.app;
const SAMPLE = { head: 'Sample match', rows: [['Harbour Hawks', '46/2 (5.0)'], ['Metro Strikers', '39/3 (4.1)']], note: 'Metro Strikers need 8 from 5 balls' };
let user = null;

function drawBoard({ head, rows, note }) {
  $('board').replaceChildren(h('p', { class: 'big-head' }, head), ...rows.map(([team, text]) => {
    const part = (text || '').split(' & ').pop().match(/^(\S+) \((.+)\)$/);
    return h('div', { class: 'big-row' }, h('div', {}, h('div', { class: 'team' }, team), h('div', { class: 'small' }, part ? part[2] + ' overs' : 'Yet to bat')), part ? tiles(part[1]) : null);
  }), h('p', { class: 'big-note' }, note));
}

function drawActions(match) {
  const link = (text, href, main) => h('a', { class: 'btn' + (main ? ' main' : ''), href }, text);
  $('actions').replaceChildren(...(match
    ? [link('Resume match', pageUrl('score.html', match.tid, match.mid), true), link('Start a new match', 'new-match.html')]
    : [link('Start a match', 'new-match.html', true), link('Create a tournament', 'tournaments.html')]));
}

const section = (title, link, content) => h('section', { class: 'section' }, h('div', { class: 'row between' }, h('h2', {}, title), link), h('div', { class: 'grid' }, content));

async function drawMatches() {
  const db = await store;
  let open;
  try { open = await CV.findUnfinished({ store: db, cloud }); }
  catch (err) { open = await CV.findUnfinished({ store: db }); }
  const latest = open[0];
  drawActions(latest);
  if (latest) {
    const names = latest.info.name.split(' vs ');
    drawBoard({
      head: 'Your unfinished match', rows: [[names[0], latest.live.a], [names.slice(1).join(' vs '), latest.live.b]],
      note: latest.pending ? latest.pending + ' balls still to upload' : 'Saved ' + new Date(latest.lastEventAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    });
  } else drawBoard(SAMPLE);

  const others = open.slice(1).map(m => h('div', { class: 'card' }, h('strong', { class: 'team' }, m.info.name), h('p', { class: 'dim' }, [m.live.a, m.live.b].filter(Boolean).join(' and ') || 'Just started'),
    h('a', { class: 'btn', href: pageUrl('score.html', m.tid, m.mid) }, 'Resume match')));
  $('others').replaceChildren(...(others.length ? [section('Other unfinished matches', null, others)] : []));

  const finished = (await db.allMatches()).filter(m => m.finished)
    .sort((a, b) => String(b.info.date).localeCompare(String(a.info.date))).slice(0, 3);
  const results = await Promise.all(finished.map(async m => {
    const S = CV.replay({ ...m.setup, events: (await db.eventsFor(m.mid)).map(r => r.event) }), live = CV.liveSnapshot(S), { A, B } = m.setup.teams;
    return h('div', { class: 'card' }, h('div', { class: 'line' }, h('strong', {}, A.name), h('span', {}, live.a)), h('div', { class: 'line' }, h('strong', {}, B.name), h('span', {}, live.b)),
      h('p', { class: 'strike' }, CV.resultText(S)), h('a', { class: 'btn', href: pageUrl('match.html', m.tid, m.mid) }, 'View scorecard'));
  }));
  $('recent').replaceChildren(...(results.length ? [section('Recent results', null, results)] : []));
}

/* Reads only each tournament's summary, which keeps the home page quick. */
function readInfo(tid) {
  return new Promise(resolve => {
    let stop = null, done = false;
    const finish = info => { done = true; resolve(info && { tid, ...info }); if (stop) stop(); };
    stop = cloud.watch('tournaments/' + tid + '/info', finish, () => finish(null));
    if (done) stop();
  });
}

async function drawTournaments() {
  if (!user) { $('tournaments').replaceChildren(); return; }
  const isDone = t => ['completed', 'archived'].includes(t.status);
  const all = (await Promise.all((await cloud.myTournaments()).map(readInfo))).filter(t => t && t.kind === 'tournament')
    .sort((a, b) => isDone(a) - isDone(b) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3);
  $('tournaments').replaceChildren(...(all.length ? [section('Your tournaments', h('a', { href: 'tournaments.html' }, 'View all'), all.map(t => h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('strong', { class: 'team' }, (t.emoji || '🏆') + ' ' + t.name), h('span', { class: 'tag ' + t.status }, t.status)),
    h('p', { class: 'dim' }, t.championName ? 'Won by ' + t.championName : t.ground || 'Ground not set'),
    h('a', { class: 'btn', href: 'tournament.html?t=' + encodeURIComponent(t.tid) }, 'Open tournament'))))] : []));
}

$('join').onsubmit = event => { event.preventDefault(); location.href = 'join.html?c=' + encodeURIComponent($('code').value.trim().toUpperCase()); };
drawActions(null);
const matches = () => drawMatches().catch(err => { drawBoard(SAMPLE); toast('This browser could not open its storage: ' + err.message, true); });
accountButton($('account'), current => { user = current; matches(); drawTournaments().catch(() => {}); });
cloud.onOnline(online => { if (online) matches(); });
matches();
})(globalThis);
