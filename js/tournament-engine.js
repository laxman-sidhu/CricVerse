/* Fixtures, points table and leaderboards. All figures come from replayed matches. */
(function (root) {
'use strict';

function roundRobin(teams, legs = 1, prefix = 'L') {
  if (new Set(teams).size !== teams.length || teams.length < 2) throw new Error('Need two or more different teams');
  const rounds = [];
  if (teams.length === 3) {
    const [a, b, c] = teams;
    rounds.push([[a, b]], [[b, c]], [[c, a]]);
  } else {
    let ring = teams.length % 2 ? [...teams, null] : [...teams];
    const n = ring.length;
    for (let r = 0; r < n - 1; r++) {
      const games = [];
      for (let i = 0; i < n / 2; i++) {
        const pair = [ring[i], ring[n - 1 - i]];
        if (pair[0] !== null && pair[1] !== null) games.push(r % 2 ? pair.reverse() : pair);
      }
      rounds.push(games);
      ring = [ring[0], ring[n - 1], ...ring.slice(1, n - 1)];
    }
  }
  const out = [];
  for (let leg = 0; leg < legs; leg++) {
    rounds.forEach((games, r) => games.forEach(([a, b]) => out.push({
      id: prefix + (out.length + 1), stage: 'League', round: leg * rounds.length + r + 1,
      a: leg % 2 ? b : a, b: leg % 2 ? a : b
    })));
  }
  return out;
}

/* Entrants are team ids or placeholders such as {rank:1}. Top seeds get byes. */
function knockout(entrants, prefix = 'K') {
  if (entrants.length < 2) throw new Error('Need two or more teams');
  let order = [1];
  while (order.length < entrants.length) {
    const size = order.length * 2;
    order = order.flatMap(seed => [seed, size + 1 - seed]);
  }
  let slots = order.map(seed => entrants[seed - 1]);
  const out = [];
  for (let round = 1; slots.length > 1; round++) {
    const stage = { 2: 'Final', 4: 'Semifinal', 8: 'Quarterfinal' }[slots.length] || 'Round of ' + slots.length;
    const next = [];
    for (let i = 0; i < slots.length; i += 2) {
      const a = slots[i], b = slots[i + 1];
      if (a === undefined || b === undefined) { next.push(a === undefined ? b : a); continue; }
      const id = prefix + (out.length + 1);
      out.push({ id, stage, round, a, b });
      next.push({ winnerOf: id });
    }
    slots = next;
  }
  return out;
}

function leaguePlusKnockout(teams, qualifiers = 2, legs = 1) {
  if (qualifiers > teams.length) throw new Error('More qualifiers than teams');
  return [...roundRobin(teams, legs), ...knockout(Array.from({ length: qualifiers }, (_, i) => ({ rank: i + 1 })))];
}

function groupStage(teams, groupCount, qualifiersPerGroup = 2) {
  const groups = Array.from({ length: groupCount }, () => []);
  teams.forEach((team, i) => groups[i % groupCount].push(team));
  if (groups.some(g => g.length < Math.max(2, qualifiersPerGroup))) throw new Error('Too few teams for that many groups');
  const names = groups.map((_, i) => String.fromCharCode(65 + i));
  const fixtures = groups.flatMap((g, i) =>
    roundRobin(g, 1, 'G' + names[i]).map(f => ({ ...f, stage: 'Group ' + names[i], group: names[i] })));
  const seeds = [];
  for (let rank = 1; rank <= qualifiersPerGroup; rank++) names.forEach(group => seeds.push({ group, rank }));
  return { groups: Object.fromEntries(names.map((n, i) => [n, groups[i]])), fixtures: [...fixtures, ...knockout(seeds)] };
}

/* winners: {fixtureId: teamId}. teamAtRank(rank, group) returns an id once known. */
function resolveFixtures(fixtures, winners, teamAtRank) {
  const resolve = x => typeof x !== 'object' ? x
    : x.winnerOf ? winners[x.winnerOf] || x : (teamAtRank && teamAtRank(x.rank, x.group)) || x;
  return fixtures.map(f => ({ ...f, a: resolve(f.a), b: resolve(f.b) }));
}

/* games: [{a: teamId, b: teamId, state}], where side A is team a. */
function pointsTable(teamIds, games, points, order = ['points', 'nrr', 'wins']) {
  const rows = new Map(teamIds.map(id => [id, {
    team: id, played: 0, wins: 0, losses: 0, ties: 0, noResults: 0, points: 0,
    runsFor: 0, oversFor: 0, runsAgainst: 0, oversAgainst: 0, nrr: 0
  }]));
  for (const g of games) {
    const S = g.state, result = S.result, A = rows.get(g.a), B = rows.get(g.b);
    if (!result || !A || !B) continue;
    const P = { ...S.rules.points, ...points };
    A.played++; B.played++;
    if (result.type === 'win') {
      const [w, l] = result.winner === 'A' ? [A, B] : [B, A];
      w.wins++; w.points += P.win; l.losses++; l.points += P.loss;
    } else if (result.type === 'tie') {
      for (const r of [A, B]) { r.ties++; r.points += P.tie; }
    } else {
      for (const r of [A, B]) { r.noResults++; r.points += P.noResult; }
      continue; // no-results do not affect net run rate
    }
    for (const I of S.innings.filter(i => !i.superOver)) {
      const [bat, bowl] = I.bat === 'A' ? [A, B] : [B, A];
      const balls = I.done === 'allout' && S.rules.allOutCountsFullOvers ? I.maxBalls : I.legal;
      const overs = balls / S.rules.ballsPerOver;
      bat.runsFor += I.runs; bat.oversFor += overs;
      bowl.runsAgainst += I.runs; bowl.oversAgainst += overs;
    }
  }
  const list = [...rows.values()];
  for (const r of list) {
    r.nrr = (r.oversFor ? r.runsFor / r.oversFor : 0) - (r.oversAgainst ? r.runsAgainst / r.oversAgainst : 0);
  }
  list.sort((x, y) => {
    for (const key of order) if (Math.abs(y[key] - x[key]) > 1e-9) return y[key] - x[key];
    return String(x.team).localeCompare(String(y.team));
  });
  return list.map((r, i) => ({ position: i + 1, ...r }));
}

function playerStats(states) {
  const all = {};
  const get = id => all[id] || (all[id] = {
    id, innings: 0, notOuts: 0, runs: 0, balls: 0, fours: 0, sixes: 0, highest: 0, fifties: 0, hundreds: 0,
    ballsBowled: 0, conceded: 0, wickets: 0, maidens: 0, best: null, catches: 0, stumpings: 0, runOuts: 0,
    oversBowled: 0
  });
  for (const S of states) for (const I of S.innings) {
    if (I.superOver) continue; // Super Overs are kept out of player statistics
    for (const r of Object.values(I.batting)) {
      const p = get(r.id);
      p.innings++; p.runs += r.r; p.balls += r.b; p.fours += r.f4; p.sixes += r.f6;
      p.highest = Math.max(p.highest, r.r);
      if (r.r >= 100) p.hundreds++; else if (r.r >= 50) p.fifties++;
      if (!r.out) p.notOuts++;
      else if (r.out.fielder) {
        const f = get(r.out.fielder);
        if (r.out.how === 'caught') f.catches++;
        if (r.out.how === 'stumped') f.stumpings++;
        if (r.out.how === 'runout') f.runOuts++;
      }
    }
    for (const r of Object.values(I.bowling)) {
      const p = get(r.id);
      p.ballsBowled += r.balls; p.oversBowled += r.balls / S.rules.ballsPerOver;
      p.conceded += r.r; p.wickets += r.w; p.maidens += r.m;
      if (!p.best || r.w > p.best.w || (r.w === p.best.w && r.r < p.best.r)) p.best = { w: r.w, r: r.r };
    }
  }
  for (const p of Object.values(all)) {
    const outs = p.innings - p.notOuts;
    p.average = outs ? p.runs / outs : null;
    p.strikeRate = p.balls ? p.runs * 100 / p.balls : null;
    p.economy = p.oversBowled ? p.conceded / p.oversBowled : null;
    p.bowlingAverage = p.wickets ? p.conceded / p.wickets : null;
    p.bowlingStrikeRate = p.wickets ? p.ballsBowled / p.wickets : null;
  }
  return all;
}

/* min: e.g. {balls: 30} or {ballsBowled: 24} to set qualification thresholds. */
function leaderboard(stats, key, { ascending = false, min = {}, limit = 10 } = {}) {
  return Object.values(stats)
    .filter(p => p[key] !== null && Object.entries(min).every(([k, v]) => p[k] >= v))
    .filter(p => ascending || p[key] > 0)
    .sort((x, y) => (ascending ? x[key] - y[key] : y[key] - x[key]) || String(x.id).localeCompare(String(y.id)))
    .slice(0, limit);
}

root.CV = Object.assign(root.CV || {}, {
  roundRobin, knockout, leaguePlusKnockout, groupStage, resolveFixtures, pointsTable, playerStats, leaderboard
});
})(globalThis);
