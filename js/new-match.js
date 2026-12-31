/* Creates a single match and opens the scoring screen. */
(function (root) {
'use strict';
const CV = root.CV, { $, h, toast, cloud, store, accountButton, pageUrl } = CV.app;
const f = $('form').elements;
let user = null;
const parseNames = text => text.split(/[,\n]/).map(x => x.trim().replace(/\.$/, '')).filter(Boolean);

function refreshHints() {
  for (const [side, i] of [['A', 0], ['B', 1]]) {
    const n = parseNames(f['players' + side].value).length;
    $('count' + side).textContent = n ? n + (n === 1 ? ' player' : ' players') : '';
    f.toss.options[i].textContent = f['name' + side].value.trim() || 'Team ' + side;
  }
  document.querySelectorAll('#overs button').forEach(b => { b.className = b.textContent === f.overs.value ? 'on' : ''; });
}

function readForm() {
  const teams = {};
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
    if (f[key].value === '' || !Number.isInteger(n) || n < min || n > max) throw new Error(label + ' must be a whole number from ' + min + ' to ' + max);
    return n;
  };
  const rules = {
    overs: whole('overs', 1, 50, 'Overs'), maxOversPerBowler: whole('maxOvers', 0, 50, 'Overs per bowler') || null,
    maxConsecutiveOvers: f.consecutive.checked ? 99 : 1, widePenalty: whole('wide', 0, 5, 'Wide runs'), noBallPenalty: whole('noball', 0, 5, 'No-ball runs'),
    lastManBats: f.lastMan.checked, freeHit: f.freeHit.checked, retiredHurtReturns: f.retired.checked,
    oneTipOneHand: f.oneTip.checked, superOver: f.superOver.checked, bannedDismissals: f.noLbw.checked ? ['lbw'] : []
  };
  if (rules.maxOversPerBowler && rules.maxOversPerBowler * Math.min(teams.A.players.length, teams.B.players.length) < rules.overs) throw new Error('There are not enough bowlers for that overs limit');
  const winner = f.toss.value;
  return {
    setup: { rules, teams }, visibility: f.isPublic.checked ? 'public' : 'private',
    info: {
      name: teams.A.name + ' vs ' + teams.B.name, ground: f.ground.value.trim().slice(0, 60), date: new Date().toISOString(),
      tossWinner: winner, tossDecision: f.decision.value, batFirst: f.decision.value === 'bat' ? winner : winner === 'A' ? 'B' : 'A'
    }
  };
}

$('overs').append(...[4, 5, 6, 8, 10, 12, 15, 20].map(n => h('button', { type: 'button', onclick: () => { f.overs.value = n; refreshHints(); } }, String(n))));
$('form').oninput = refreshHints;
$('form').onsubmit = async event => {
  event.preventDefault();
  $('start').disabled = true;
  try {
    const { setup, info, visibility } = readForm();
    if (!cloud.online) throw new Error('Connect to the internet to create a match. After that you can score offline.');
    if (!user) await cloud.signInHost();
    const { tid } = await cloud.createTournament({ name: info.name.slice(0, 80), kind: 'single', visibility, status: 'live', rules: setup.rules });
    const { mid } = await CV.createMatch({ store: await store, tid, info, setup });
    location.href = pageUrl('score.html', tid, mid);
  } catch (err) { toast(err.message, true); $('start').disabled = false; }
};
accountButton($('account'), current => { user = current; $('start').textContent = user ? 'Create match' : 'Sign in and create match'; });
refreshHints();
})(globalThis);
