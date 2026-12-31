(function (root) {
'use strict';
const CV = root.CV;
function eq(actual, expected, what) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(what + ': expected ' + b + ', got ' + a);
}
const squad = team => [1, 2, 3].map(n => ({ id: team + n, name: team + n }));

/* One over each: the first ball scores the runs and the rest are dots. */
function card(a, b, runsA, runsB) {
  const events = [], add = (type, data = {}) => events.push({ id: 'e' + events.length, seq: events.length, type, ...data });
  for (const [side, bat, bowl, runs] of [['A', a, b, runsA], ['B', b, a, runsB]]) {
    add('innings', { bat: side, striker: bat + 1, nonStriker: bat + 2, bowler: bowl + 1 });
    [runs, 0, 0, 0, 0, 0].forEach(r => add('ball', { runs: r }));
  }
  const teams = { A: { name: a, players: squad(a) }, B: { name: b, players: squad(b) } };
  return { ...CV.replay({ rules: { overs: 1 }, teams, events }), info: { aId: a, bId: b } };
}

function tournament(teams, fixtures, extra = {}) {
  const t = { rules: '{}', teams: Object.fromEntries(teams.map(x => [x, { name: x }])), fixtures: {}, ...extra };
  fixtures.forEach((f, order) => { t.fixtures[f.id] = { ...f, order, ko: f.id[0] === 'K' }; });
  return t;
}
const play = (t, cards, id, a, b, ra, rb) => { t.fixtures[id].mid = 'm' + id; cards['m' + id] = card(a, b, ra, rb); };
const find = (view, id) => view.fixtures.find(f => f.id === id);

const tests = {
  'Top two reach the final only after the league ends'() {
    const t = tournament(['P', 'Q', 'R'], CV.leaguePlusKnockout(['P', 'Q', 'R'], 2)), cards = {};
    play(t, cards, 'L1', 'P', 'Q', 6, 1); play(t, cards, 'L2', 'Q', 'R', 4, 1);
    eq(find(CV.tournamentView(t, cards), 'K1').a, { rank: 1 }, 'waiting');
    play(t, cards, 'L3', 'R', 'P', 1, 6);
    let view = CV.tournamentView(t, cards);
    eq([find(view, 'K1').a, find(view, 'K1').b, view.champion], ['P', 'Q', null], 'finalists');
    play(t, cards, 'K1', 'P', 'Q', 1, 4); view = CV.tournamentView(t, cards);
    eq([view.champion, view.runnerUp], ['Q', 'P'], 'champion');
  },
  'Knockout matches do not change league points'() {
    const t = tournament(['P', 'Q', 'R'], CV.leaguePlusKnockout(['P', 'Q', 'R'], 2)), cards = {};
    play(t, cards, 'L1', 'P', 'Q', 6, 1); play(t, cards, 'K1', 'P', 'Q', 6, 1);
    eq([CV.tournamentView(t, cards).tables[0].rows[0].played, CV.tournamentView(t, cards).tables[0].rows[0].points], [1, 2], 'league only');
  },
  'A cancelled match does not block qualification'() {
    const t = tournament(['P', 'Q', 'R'], CV.leaguePlusKnockout(['P', 'Q', 'R'], 2)), cards = {};
    play(t, cards, 'L1', 'P', 'Q', 6, 1); play(t, cards, 'L2', 'Q', 'R', 4, 1); t.fixtures.L3.cancelled = true;
    eq(find(CV.tournamentView(t, cards), 'K1').a, 'P', 'qualified');
  },
  'Host can advance a team from a tied knockout'() {
    const t = tournament(['P', 'Q', 'R', 'S'], CV.knockout(['P', 'Q', 'R', 'S'])), cards = {};
    play(t, cards, 'K1', 'P', 'S', 2, 2); eq(find(CV.tournamentView(t, cards), 'K3').a, { winnerOf: 'K1' }, 'tie');
    t.fixtures.K1.advance = 'S'; eq(find(CV.tournamentView(t, cards), 'K3').a, 'S', 'advanced');
  },
  'Group winners cross over in the semifinals'() {
    const g = CV.groupStage(['P', 'Q', 'R', 'S'], 2, 2), t = tournament(['P', 'Q', 'R', 'S'], g.fixtures, { groups: g.groups }), cards = {};
    play(t, cards, 'GA1', 'P', 'R', 6, 1); play(t, cards, 'GB1', 'Q', 'S', 1, 6);
    const view = CV.tournamentView(t, cards), k1 = find(view, 'K1'), k2 = find(view, 'K2');
    eq([k1.a, k1.b, k2.a, k2.b], ['P', 'Q', 'S', 'R'], 'semifinals');
  },
  'Awards come from the scorecards'() {
    const t = tournament(['P', 'Q'], CV.roundRobin(['P', 'Q'])), cards = {};
    play(t, cards, 'L1', 'P', 'Q', 6, 4);
    const view = CV.tournamentView(t, cards);
    eq([view.awards.orangeCap, view.awards.purpleCap, view.champion, find(view, 'L1').best], ['P1', null, 'P', 'P1'], 'awards');
  }
};

const earlier = CV.runTests;
CV.runTests = () => [...earlier(), ...Object.entries(tests).map(([name, run]) => {
  try { run(); return { name, ok: true }; }
  catch (error) { return { name, ok: false, error: error.message }; }
})];
})(globalThis);
