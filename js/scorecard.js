/* Draws scoreboards and scorecards from a replayed match or a saved final card. */
(function (root) {
'use strict';
const CV = root.CV, { h } = CV.app;

function namesOf(teams) {
  const names = {};
  for (const side of ['A', 'B']) teams[side].players.forEach(p => { names[p.id] = p.name; });
  return id => names[id] || '-';
}

function resultText(S) {
  const r = S.result;
  if (!r) return '';
  if (r.type === 'tie') return 'Match tied';
  if (r.type === 'noresult') return 'No result';
  if (r.type === 'abandoned') return 'Match abandoned';
  const team = S.teams[r.winner].name;
  return r.margin === 'Super Over' ? team + ' won in the Super Over' : team + ' won' + (r.margin ? ' by ' + r.margin : '');
}

function ballStrip(balls) {
  const labels = typeof balls === 'string' ? balls.split(' ').filter(Boolean) : balls.map(b => b.label);
  return h('div', { class: 'balls' }, labels.map(text => h('span', {
    class: 'ball' + (text.includes('W') ? ' wkt' : text === '4' ? ' four' : text === '6' ? ' six' : '')
  }, text === '0' ? '•' : text)));
}

const figures = (S, r) => CV.oversText(r.balls, S.rules.ballsPerOver) + '-' + r.m + '-' + r.r + '-' + r.w;

let shown = { text: '', before: '', at: 0 };

function scoreboard(S) {
  const I = S.innings[S.innings.length - 1];
  if (!I) return h('div', { class: 'board' }, h('div', { class: 'team' }, S.teams.A.name + ' v ' + S.teams.B.name), h('div', { class: 'dim' }, 'Not started yet'));
  const sum = CV.summary(S), over = S.status === 'completed' || S.status === 'abandoned', perOver = S.rules.ballsPerOver;
  const status = { live: 'Live', break: 'Innings break', paused: 'Paused' }[S.status];
  if (sum.score !== shown.text) shown = { text: sum.score, before: shown.text, at: Date.now() };
  const fact = (label, value) => h('div', {}, h('span', {}, label + ' '), h('b', {}, value));
  return h('div', { class: 'board' },
    h('div', { class: 'row between' }, h('span', { class: 'team' }, S.teams[I.bat].name + (I.superOver ? ' (Super Over)' : '')), status && h('span', { class: 'state ' + S.status }, status)),
    h('div', { class: 'row score-row' }, CV.app.tiles(sum.score, Date.now() - shown.at < 350 ? shown.before : ''), h('span', { class: 'overs' }, h('b', {}, sum.overs), 'of ' + I.maxBalls / perOver + ' overs')),
    S.result && h('div', { class: 'result' }, resultText(S)),
    sum.need !== null && !over && !I.done && h('div', { class: 'need' }, 'Need ' + sum.need + ' from ' + sum.ballsLeft + ' balls'),
    h('div', { class: 'facts' }, fact('Run rate', sum.crr.toFixed(2)), sum.target !== null && fact('Target', String(sum.target)), sum.rrr !== null && !over && fact('Required', sum.rrr.toFixed(2))),
    I.freeHit && !I.done && h('div', { class: 'free-hit' }, 'Free hit'),
    S.innings.length > 1 && h('div', { class: 'earlier' }, S.innings.slice(0, -1).map(i => h('div', { class: 'line' },
      h('span', {}, S.teams[i.bat].name + (i.superOver ? ' (Super Over)' : '')), h('b', {}, i.runs + '/' + i.wickets + ' (' + CV.oversText(i.legal, perOver) + ')')))));
}

function howOut(r, name) {
  if (!r.out) return r.retired ? 'retired hurt' : 'not out';
  const { how, fielder, bowler } = r.out, f = fielder ? name(fielder) : '', b = bowler ? ' b ' + name(bowler) : '';
  return {
    bowled: b.trim(), lbw: 'lbw' + b, hitwicket: 'hit wicket' + b, caught: (f ? 'c ' + f : 'caught') + b,
    stumped: (f ? 'st ' + f : 'stumped') + b, runout: 'run out' + (f ? ' (' + f + ')' : ''),
    obstructing: 'obstructing the field', hittwice: 'hit the ball twice', retiredout: 'retired out'
  }[how] || how;
}

const table = (head, rows) => h('div', { class: 'scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
  h('tbody', {}, rows.map(row => h('tr', {}, row.map(x => h('td', {}, x)))))));

function inningsCard(S, I) {
  const name = namesOf(S.teams), perOver = S.rules.ballsPerOver, x = I.extras;
  const inOrder = list => Object.values(list).sort((a, b) => a.order - b.order);
  const yetToBat = S.teams[I.bat].players.filter(p => !I.batting[p.id]).map(p => p.name);
  const overs = [...I.overs, ...(I.over && I.over.balls.length ? [I.over] : [])];
  return h('section', { class: 'card' },
    h('h2', {}, S.teams[I.bat].name + (I.superOver ? ' (Super Over)' : '') + ': ' + I.runs + '/' + I.wickets + ' (' + CV.oversText(I.legal, perOver) + ')'),
    table(['Batter', 'R', 'B', '4s', '6s', 'SR'], inOrder(I.batting).map(r => [
      h('div', {}, name(r.id) + (!I.done && r.id === I.striker ? ' *' : ''), h('div', { class: 'small dim' }, howOut(r, name))),
      r.r, r.b, r.f4, r.f6, r.b ? (r.r * 100 / r.b).toFixed(1) : '-'])),
    h('p', { class: 'small' }, 'Extras ' + (x.wd + x.nb + x.b + x.lb + x.p) + ' (w ' + x.wd + ', nb ' + x.nb + ', b ' + x.b + ', lb ' + x.lb + ', p ' + x.p + ')'),
    yetToBat.length > 0 && h('p', { class: 'small dim' }, (I.done ? 'Did not bat: ' : 'Yet to bat: ') + yetToBat.join(', ')),
    h('h3', {}, 'Bowling'),
    table(['Bowler', 'O', 'M', 'R', 'W', 'Econ'], inOrder(I.bowling).map(r => [
      name(r.id), CV.oversText(r.balls, perOver), r.m, r.r, r.w, r.balls ? (r.r * perOver / r.balls).toFixed(2) : '-'])),
    I.fow.length > 0 && [h('h3', {}, 'Fall of wickets'), h('p', { class: 'small' },
      I.fow.map(f => f.score + '/' + f.wicket + ' (' + name(f.player) + ', ' + CV.oversText(f.balls, perOver) + ')').join(' · '))],
    I.partnerships.length > 0 && [h('h3', {}, 'Partnerships'), h('p', { class: 'small' },
      I.partnerships.map(p => p.batters.map(name).join(' & ') + ': ' + p.runs + ' (' + p.balls + ')').join(' · '))],
    h('details', {}, h('summary', {}, 'Over by over'), overs.map((o, i) => h('div', {},
      h('div', { class: 'small dim' }, 'Over ' + (i + 1) + ' · ' + o.bowlers.map(name).join(', ') + ' · ' + o.runs + ' runs'), ballStrip(o.balls)))));
}

Object.assign(CV, { namesOf, resultText, ballStrip, figures, scoreboard, inningsCard });
})(globalThis);
