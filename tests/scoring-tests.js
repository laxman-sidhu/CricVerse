(function (root) {
'use strict';
const CV = root.CV;
const squad = (s, n) => Array.from({ length: n }, (_, i) => ({ id: s + (i + 1), name: s.toUpperCase() + (i + 1) }));

function game(rules = {}, size = 11) {
  const match = {
    id: 'm1', rules: { overs: 2, ...rules }, events: [],
    teams: { A: { name: 'Alpha', players: squad('a', size) }, B: { name: 'Bravo', players: squad('b', size) } }
  };
  const g = {
    match,
    add(type, data = {}) {
      const n = match.events.length + 1;
      match.events.push({ id: 'e' + n, seq: n, type, ...data });
      return g;
    },
    start(bat = 'A', data = {}) {
      const x = bat.toLowerCase(), y = bat === 'A' ? 'b' : 'a';
      return g.add('innings', { bat, striker: x + 1, nonStriker: x + 2, bowler: y + 1, ...data });
    },
    ball(runs = 0, data = {}) { return g.add('ball', { runs, ...data }); },
    dots(n) { while (n--) g.ball(0); return g; },
    out(how, out, data = {}, ball = {}) { return g.ball(ball.runs || 0, { ...ball, wicket: { how, out, ...data } }); },
    get S() { return CV.replay(match); },
    get I() { const all = g.S.innings; return all[all.length - 1]; }
  };
  return g;
}

function eq(actual, expected, what) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(what + ': expected ' + b + ', got ' + a);
}
const clean = g => eq(g.S.rejected, [], 'rejected events');

const tests = {
  'Dot, 1, 2, 3, 4, 6 and end-of-over rotation'() {
    const g = game().start(); [0, 1, 2, 3, 4, 6].forEach(r => g.ball(r)); clean(g);
    const I = g.I;
    eq([I.runs, I.legal], [16, 6], 'total and balls');
    eq([I.batting.a1.r, I.batting.a1.b, I.batting.a2.r, I.batting.a2.b], [11, 4, 5, 2], 'batters');
    eq([I.batting.a1.f4, I.batting.a1.f6], [1, 1], 'boundaries');
    eq([I.striker, I.bowler, I.bowling.b1.r], ['a2', null, 16], 'strike and bowler');
  },
  'Wide'() {
    const g = game().start().ball(0, { kind: 'wd' }); clean(g);
    eq([g.I.runs, g.I.legal, g.I.batting.a1.b, g.I.bowling.b1.r, g.I.extras.wd], [1, 0, 0, 1, 1], 'wide');
  },
  'Wide with one run rotates strike'() {
    const g = game().start().ball(1, { kind: 'wd' });
    eq([g.I.runs, g.I.striker], [2, 'a2'], 'wide plus run');
  },
  'No-ball with four off the bat'() {
    const g = game().start().ball(4, { kind: 'nb' }); clean(g);
    const I = g.I;
    eq([I.runs, I.legal, I.batting.a1.r, I.batting.a1.b, I.batting.a1.f4, I.extras.nb, I.bowling.b1.r, I.freeHit],
      [5, 0, 4, 1, 1, 1, 5, true], 'no-ball');
  },
  'No-ball with byes'() {
    const g = game().start().ball(2, { kind: 'nb', off: 'b' });
    eq([g.I.runs, g.I.extras.b, g.I.batting.a1.r, g.I.bowling.b1.r], [3, 2, 0, 1], 'no-ball byes');
  },
  'Bye and leg bye'() {
    const g = game().start().ball(1, { kind: 'b' }).ball(4, { kind: 'lb' }); clean(g);
    eq([g.I.runs, g.I.legal, g.I.bowling.b1.r, g.I.extras.b, g.I.extras.lb, g.I.striker],
      [5, 2, 0, 1, 4, 'a2'], 'byes');
  },
  'Maiden over is not broken by byes'() {
    const g = game().start().ball(4, { kind: 'b' }).dots(5);
    eq(g.I.bowling.b1.m, 1, 'maidens');
  },
  'Wicket on a legal delivery'() {
    const g = game().start().ball(4).out('bowled', 'a1', { next: 'a3' }); clean(g);
    eq([g.I.wickets, g.I.striker, g.I.nonStriker, g.I.bowling.b1.w], [1, 'a3', 'a2', 1], 'wicket');
    eq([g.I.fow[0].score, g.I.partnerships[0].runs], [4, 4], 'fall and partnership');
  },
  'Run-out with a completed run'() {
    const g = game().start().out('runout', 'a2', { fielder: 'b5', next: 'a3', newOnStrike: false }, { runs: 1 }); clean(g);
    eq([g.I.runs, g.I.batting.a1.r, g.I.wickets, g.I.bowling.b1.w, g.I.striker, g.I.nonStriker],
      [1, 1, 1, 0, 'a1', 'a3'], 'run-out');
  },
  'Bowled on a no-ball is refused, run-out is allowed'() {
    const bad = game().start().out('bowled', 'a1', {}, { kind: 'nb' });
    eq([bad.S.rejected.length, bad.I.wickets, bad.I.runs], [1, 0, 0], 'bowled');
    const good = game().start().out('runout', 'a1', { next: 'a3' }, { kind: 'nb' }); clean(good);
    eq([good.I.wickets, good.I.runs, good.I.legal], [1, 1, 0], 'run-out');
  },
  'Wicket on the last ball of an over'() {
    const g = game().start().dots(5).out('caught', 'a1', { fielder: 'b3', next: 'a3' }); clean(g);
    eq([g.I.striker, g.I.nonStriker], ['a2', 'a3'], 'ends');
  },
  'Ball is refused until the next batter is chosen'() {
    const g = game().start().out('bowled', 'a1');
    eq(g.I.needBatter, true, 'needs batter');
    g.ball(1); eq(g.S.rejected.length, 1, 'refused');
    g.add('batter', { player: 'a3' }); eq([g.I.striker, g.I.needBatter], ['a3', false], 'filled');
  },
  'Retired hurt is not a wicket and can return'() {
    const g = game({}, 3).start().add('retire', { who: 'a1', how: 'hurt', next: 'a3' }).out('bowled', 'a3', { next: 'a1' }); clean(g);
    eq([g.I.wickets, g.I.striker, g.I.done], [1, 'a1', null], 'retired');
  },
  'All out'() {
    const g = game({}, 3).start().out('bowled', 'a1', { next: 'a3' }).out('bowled', 'a3'); clean(g);
    eq([g.I.done, g.I.wickets, g.S.status], ['allout', 2, 'break'], 'all out');
  },
  'Last man bats alone and keeps strike'() {
    const g = game({ lastManBats: true }, 3).start().out('bowled', 'a1', { next: 'a3' }).out('bowled', 'a3').ball(1); clean(g);
    eq([g.I.striker, g.I.done], ['a2', null], 'alone');
    g.out('bowled', 'a2'); eq([g.I.done, g.I.wickets], ['allout', 3], 'finished');
  },
  'Successful chase ends the match'() {
    const g = game({ overs: 1 }).start().ball(4).dots(5).start('B').ball(4).ball(1); clean(g);
    eq([g.S.status, g.S.result.winner, g.S.result.margin, g.I.legal], ['completed', 'B', '10 wickets', 2], 'chase');
  },
  'Defended total'() {
    const g = game({ overs: 1 }).start().ball(4).dots(5).start('B').dots(6); clean(g);
    eq([g.S.result.winner, g.S.result.margin], ['A', '4 runs'], 'defended');
  },
  'Tie without a Super Over'() {
    const g = game({ overs: 1 }).start().dots(6).start('B').dots(6);
    eq(g.S.result.type, 'tie', 'tie');
  },
  'Super Over'() {
    const g = game({ overs: 1, superOver: true }).start().dots(6).start('B').dots(6);
    eq([g.S.needSuperOver, g.S.status], [true, 'break'], 'due');
    g.start('B', { superOver: true }).ball(1).dots(5).start('A', { superOver: true }).ball(2); clean(g);
    eq([g.S.result.winner, g.S.result.margin], ['A', 'Super Over'], 'winner');
    eq(CV.playerStats([g.S]).a1.runs, 0, 'excluded from stats');
  },
  'Two-innings match won by an innings'() {
    const g = game({ overs: 1, inningsPerTeam: 2 }).start().ball(4).dots(5).start('B').dots(6).start('B').dots(6); clean(g);
    eq([g.S.result.winner, g.S.result.margin], ['A', 'an innings and 4 runs'], 'innings win');
  },
  'Penalty runs to the fielding side raise the target'() {
    const g = game({ overs: 1 }).start().dots(6).start('B').add('penalty', { to: 'bowl', runs: 5 }); clean(g);
    eq(CV.summary(g.S).target, 6, 'target');
  },
  'Bowler limits'() {
    const g = game({ overs: 4, maxOversPerBowler: 1 }).start().dots(6).add('bowler', { player: 'b1' });
    eq(g.S.rejected.length, 1, 'consecutive');
    g.add('bowler', { player: 'b2' }).dots(6).add('bowler', { player: 'b1' });
    eq(g.S.rejected.length, 2, 'maximum');
  },
  'Undo restores the exact earlier state'() {
    const g = game().start().ball(4).dots(4), before = JSON.stringify(g.S.innings);
    g.out('bowled', 'a1', { next: 'a3' }).add('bowler', { player: 'b2' });
    let n = 0; g.match.events.push(...CV.undoLast(g.match, () => 'u' + ++n));
    eq(JSON.stringify(g.S.innings) === before, true, 'restored'); clean(g);
    eq(g.match.events.length, 10, 'audit history kept');
  },
  'Editing an earlier ball recalculates later balls'() {
    const g = game().start().ball(1).ball(1);
    eq([g.I.batting.a1.r, g.I.batting.a2.r], [1, 1], 'before');
    g.add('edit', { ref: 'e2', patch: { runs: 4 } }); clean(g);
    eq([g.I.batting.a1.r, g.I.batting.a2.r, g.I.runs, g.I.striker], [5, 0, 5, 'a2'], 'after');
  },
  'Duplicate events count once'() {
    const g = game().start().ball(4); g.match.events.push({ ...g.match.events[1] });
    eq([g.I.runs, g.I.legal], [4, 1], 'duplicate');
  },
  'Events synchronised out of order give the same score'() {
    const g = game().start().ball(1).ball(2).out('bowled', 'a2', { next: 'a3' }), before = JSON.stringify(g.S);
    g.match.events.reverse(); eq(JSON.stringify(g.S) === before, true, 'same state');
  },
  'Saved match reloads to the same state'() {
    const g = game().start().ball(3).ball(0, { kind: 'nb' });
    eq(JSON.stringify(CV.replay(JSON.parse(JSON.stringify(g.match)))) === JSON.stringify(g.S), true, 'reload');
    eq(g.S.status, 'live', 'not completed by closing');
  },
  'Pause and resume'() {
    const g = game().start().ball(1).add('pause').ball(6);
    eq([g.S.status, g.I.runs, g.S.rejected.length], ['paused', 1, 1], 'paused');
    g.add('resume').ball(2); eq([g.S.status, g.I.runs], ['live', 3], 'resumed');
  },
  'League fixtures have no duplicates'() {
    for (const [n, legs, count] of [[3, 1, 3], [4, 1, 6], [5, 1, 10], [4, 2, 12], [7, 1, 21]]) {
      const f = CV.roundRobin(Array.from({ length: n }, (_, i) => 'T' + i), legs);
      eq(f.length, count, n + ' teams');
      eq(new Set(f.map(x => x.a + '|' + x.b)).size, count, 'unique ' + n);
    }
  },
  'Knockout byes and advancement'() {
    const f = CV.knockout(['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
    eq([f.length, f[4].stage], [5, 'Final'], 'six teams');
    const next = CV.resolveFixtures(f, { K1: 'T5', K2: 'T3' });
    eq([next[2].a, next[2].b, next[3].a, next[3].b], ['T1', 'T5', 'T2', 'T3'], 'advance');
    eq(CV.leaguePlusKnockout(['w', 'x', 'y', 'z']).length, 7, 'league and final');
  },
  'Points table and NRR with an all-out side'() {
    const play = full => {
      const g = game({ overs: 1, allOutCountsFullOvers: full }, 3).start().ball(6).ball(4).dots(4)
        .start('B').ball(4).out('bowled', 'b1', { next: 'b3' }).out('bowled', 'b3'); clean(g);
      return CV.pointsTable(['X', 'Y'], [{ a: 'X', b: 'Y', state: g.S }]);
    };
    eq([play(true)[0].team, play(true)[0].points, play(true)[0].nrr], ['X', 2, 6], 'full quota');
    eq(play(false)[0].nrr, 2, 'actual overs');
  }
};

root.CV.runTests = () => Object.entries(tests).map(([name, run]) => {
  try { run(); return { name, ok: true }; }
  catch (error) { return { name, ok: false, error: error.message }; }
});
})(globalThis);
