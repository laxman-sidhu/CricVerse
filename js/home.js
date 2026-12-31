(function (root) {
'use strict';
const CV = root.CV, { $, h, toast, cloud, store, accountButton, pageUrl } = CV.app;
let user = null;

const parseNames = text => text.split(/[,\n]/).map(x => x.trim().replace(/\.$/, '')).filter(Boolean);

function matchRow(m, canResume) {
  const score = m.live ? [m.live.a, m.live.b].filter(Boolean).join('  |  ') : '';
  return h('div', { class: 'card' },
    h('strong', {}, m.info.name),
    score && h('div', {}, score),
    canResume && h('div', { class: 'small dim' }, 'Last ball saved ' + new Date(m.lastEventAt).toLocaleString()
      + (m.pending ? ' · ' + m.pending + ' waiting to upload' : ' · saved to cloud')),
    h('div', { class: 'row', style: 'margin-top:8px' },
      canResume && h('a', { class: 'btn main', href: pageUrl('score.html', m.tid, m.mid) }, 'Resume match'),
      h('a', { class: 'btn', href: pageUrl('match.html', m.tid, m.mid) }, 'View scorecard')));
}

async function refresh() {
  const db = await store;
  let unfinished;
  try { unfinished = await CV.findUnfinished({ store: db, cloud }); }
  catch (err) { unfinished = await CV.findUnfinished({ store: db }); }
  $('resume').replaceChildren(...(unfinished.length ? [h('h2', {}, 'Your previous match is available'), ...unfinished.map(m => matchRow(m, true))] : []));
  const finished = (await db.allMatches()).filter(m => m.finished).slice(-10).reverse();
  $('recent').replaceChildren(...(finished.length ? [h('h2', {}, 'Finished on this phone'), ...finished.map(m => matchRow(m, false))] : []));
}

function readForm() {
  const f = $('form').elements, teams = {};
  for (const side of ['A', 'B']) {
    const name = f['name' + side].value.trim(), players = parseNames(f['players' + side].value);
    if (!name) throw new Error('Enter both team names');
    if (players.length < 2) throw new Error(name + ' needs at least 2 players');
    if (new Set(players.map(p => p.toLowerCase())).size !== players.length) throw new Error(name + ' has the same name twice. Add an initial to tell them apart.');
    teams[side] = { name, players: players.map(p => ({ id: CV.newId(), name: p.slice(0, 40) })) };
  }
  if (teams.A.name.toLowerCase() === teams.B.name.toLowerCase()) throw new Error('The team names must be different');
  const whole = (key, min, max, label) => {
    const n = Number(f[key].value);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(label + ' must be a whole number from ' + min + ' to ' + max);
    return n;
  };
  const rules = {
    overs: whole('overs', 1, 50, 'Overs'),
    maxOversPerBowler: whole('maxOvers', 0, 50, 'Overs per bowler') || null,
    maxConsecutiveOvers: f.consecutive.checked ? 99 : 1,
    widePenalty: whole('wide', 0, 5, 'Wide runs'), noBallPenalty: whole('noball', 0, 5, 'No-ball runs'),
    lastManBats: f.lastMan.checked, freeHit: f.freeHit.checked, retiredHurtReturns: f.retired.checked,
    oneTipOneHand: f.oneTip.checked, superOver: f.superOver.checked,
    bannedDismissals: f.noLbw.checked ? ['lbw'] : []
  };
  const bowlers = Math.min(teams.A.players.length, teams.B.players.length);
  if (rules.maxOversPerBowler && rules.maxOversPerBowler * bowlers < rules.overs) throw new Error('There are not enough bowlers for that overs limit');
  const winner = f.toss.value, bats = f.decision.value === 'bat';
  return {
    setup: { rules, teams }, visibility: f.isPublic.checked ? 'public' : 'private',
    info: {
      name: teams.A.name + ' vs ' + teams.B.name, ground: f.ground.value.trim().slice(0, 60), date: new Date().toISOString(),
      tossWinner: winner, tossDecision: f.decision.value, batFirst: bats ? winner : winner === 'A' ? 'B' : 'A'
    }
  };
}

$('form').onsubmit = async event => {
  event.preventDefault();
  const button = $('start');
  button.disabled = true;
  try {
    const { setup, info, visibility } = readForm();
    if (!user) throw new Error('Sign in with Google first');
    if (!cloud.online) throw new Error('Connect to the internet to create a match. After that you can score offline.');
    const { tid } = await cloud.createTournament({ name: info.name, kind: 'single', visibility, status: 'live', rules: setup.rules });
    const { mid } = await CV.createMatch({ store: await store, tid, info, setup });
    location.href = pageUrl('score.html', tid, mid);
  } catch (err) { toast(err.message, true); button.disabled = false; }
};

accountButton($('account'), current => { user = current; refresh(); });
cloud.onOnline(online => { if (online) refresh(); });
refresh().catch(err => toast('This browser could not open its storage: ' + err.message, true));
})(globalThis);
