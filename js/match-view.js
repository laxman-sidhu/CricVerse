/* Public, read-only match page. */
(function (root) {
'use strict';
const CV = root.CV, { $, h, toast, cloud, share, params, accountButton } = CV.app;
const tid = params.get('t'), mid = params.get('m');
let match = null, events = null, card = null, stops = [];

function draw() {
  if (!match || (!events && !card)) return;
  const S = events && events.length ? CV.replay({ ...match.setup, events }) : card || CV.replay({ ...match.setup, events: [] });
  const I = S.innings[S.innings.length - 1], name = CV.namesOf(S.teams), info = match.info, live = I && !I.done && !S.result;
  document.title = info.name + ' | CricVerse';
  $('title').textContent = info.name;
  $('details').textContent = [new Date(info.date).toLocaleDateString(), info.ground, S.rules.overs + ' overs',
    info.tossWinner && S.teams[info.tossWinner].name + ' won the toss and chose to ' + info.tossDecision].filter(Boolean).join(' · ');
  const row = (id, star) => id && I.batting[id] && h('div', { class: 'line' + (star ? ' strike' : '') }, h('span', {}, name(id) + (star ? ' *' : '')), h('span', {}, I.batting[id].r + ' (' + I.batting[id].b + ')'));
  $('board').replaceChildren(CV.scoreboard(S), ...(live ? [
    ...[row(I.striker, true), row(I.nonStriker, false)].filter(Boolean),
    ...(I.bowler ? [h('div', { class: 'line' }, h('span', {}, name(I.bowler)), h('span', {}, CV.figures(S, I.bowling[I.bowler])))] : []),
    h('div', { class: 'small dim' }, 'Partnership ' + I.stand.runs + ' (' + I.stand.balls + ')'), CV.ballStrip(I.over.balls)] : []));
  const openOvers = [...document.querySelectorAll('#innings details')].map(d => d.open);
  $('innings').replaceChildren(...S.innings.map(i => CV.inningsCard(S, i)));
  document.querySelectorAll('#innings details').forEach((d, i) => { d.open = !!openOvers[i]; });
  $('download').onclick = () => {
    const link = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ info, setup: match.setup, events, card }, null, 2)], { type: 'application/json' })), download: info.name.replace(/[^\w -]/g, '') + '.json' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };
}

async function start() {
  stops.forEach(stop => stop());
  stops = [];
  const refused = () => { if (!match) $('title').textContent = 'This match is private or does not exist. If you were invited, sign in.'; };
  const real = await cloud.ready();
  stops.push(real.watch('matches/' + tid + '/' + mid, value => {
    if (!value) { $('title').textContent = 'Match not found'; return; }
    match = { info: value.info, setup: JSON.parse(value.setup) };
    draw();
  }, refused));
  stops.push(real.watchEvents(tid, mid, async list => {
    if (!list.length) card = await real.readResult(tid, mid).catch(() => null);
    events = list;
    draw();
  }, () => {}));
}

$('share').onclick = () => share(document.title, location.href);
$('print').onclick = () => { document.querySelectorAll('details').forEach(d => { d.open = true; }); print(); };
cloud.onOnline(online => { $('connection').textContent = online ? '' : 'Reconnecting. The score may be out of date.'; });
let first = true;
accountButton($('account'), () => { if (first) { first = false; return; } start().catch(() => {}); });
start().catch(err => { $('title').textContent = 'Could not connect. Check your internet and refresh.'; toast(err.message, true); });
})(globalThis);
