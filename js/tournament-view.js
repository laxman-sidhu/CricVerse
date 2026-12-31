/* Works out standings, qualifiers, champion and awards from saved final scorecards.
 * Nothing here is typed in by hand, so a corrected match updates everything. */
(function (root) {
'use strict';
const CV = root.CV;

/* Impact points: 1 per run, 20 per wicket, 10 per catch, stumping or run-out. */
const impact = p => p.runs + 20 * p.wickets + 10 * (p.catches + p.stumpings + p.runOuts);

function topPlayer(stats, score, allowed = () => true) {
  const best = Object.values(stats).filter(p => allowed(p.id) && score(p) > 0)
    .sort((a, b) => score(b) - score(a) || String(a.id).localeCompare(String(b.id)))[0];
  return best ? best.id : null;
}

function playerOfMatch(card) {
  if (!card.result || card.result.type !== 'win') return null;
  const winners = new Set(card.teams[card.result.winner].players.map(p => p.id));
  return topPlayer(CV.playerStats([card]), impact, id => winners.has(id));
}

/* t: tournament record. cards: {mid: final scorecard}. matches: {mid: {info, live}}. */
function tournamentView(t, cards = {}, matches = {}) {
  const rules = JSON.parse(t.rules || '{}'), teamIds = Object.keys(t.teams || {});
  const list = Object.entries(t.fixtures || {}).map(([id, f]) => ({ id, ...f })).sort((a, b) => a.order - b.order);
  const cardOf = f => f.mid ? cards[f.mid] : null;
  const done = f => !!(f.cancelled || cardOf(f));
  const league = group => list.filter(f => !f.ko && (group === undefined || f.group === group));
  const buildTable = (ids, group) => CV.pointsTable(ids,
    league(group).filter(cardOf).map(f => ({ a: cardOf(f).info.aId, b: cardOf(f).info.bId, state: cardOf(f) })), rules.points);

  const tables = t.groups
    ? Object.entries(t.groups).map(([group, ids]) => ({ group, rows: buildTable(ids, group) }))
    : [{ rows: buildTable(teamIds) }];
  const complete = group => league(group).length > 0 && league(group).every(done);
  const teamAtRank = (rank, group) => {
    if (!complete(group)) return null;
    const row = tables.find(x => x.group === group).rows[rank - 1];
    return row ? row.team : null;
  };

  const winners = {};
  for (const f of list) {
    const card = cardOf(f);
    if (f.advance) winners[f.id] = f.advance;
    else if (card && card.result && card.result.type === 'win') winners[f.id] = card.result.winner === 'A' ? card.info.aId : card.info.bId;
  }
  const fixtures = CV.resolveFixtures(list, winners, teamAtRank).map(f => {
    const match = f.mid && matches[f.mid], card = cardOf(f), live = match && match.live;
    const teams = card ? card.info : match ? match.info : null; // a started match keeps its teams
    return {
      ...f, a: teams ? teams.aId : f.a, b: teams ? teams.bId : f.b, card, live, winner: winners[f.id] || null,
      state: f.cancelled ? 'cancelled' : card ? 'completed' : f.mid && live && live.status !== 'upcoming' ? 'live' : f.mid ? 'ready' : 'upcoming',
      best: card ? f.potm || playerOfMatch(card) : null
    };
  });

  let champion = null, runnerUp = null;
  const final = fixtures.filter(f => f.ko && f.stage === 'Final').pop();
  if (final && final.winner) {
    champion = final.winner;
    runnerUp = final.a === champion ? final.b : final.a;
  } else if (!final && !t.groups && fixtures.length && fixtures.every(done) && tables[0].rows.length > 1) {
    champion = tables[0].rows[0].team; runnerUp = tables[0].rows[1].team;
  }

  const stats = CV.playerStats(Object.values(cards));
  const awards = {
    orangeCap: topPlayer(stats, p => p.runs), purpleCap: topPlayer(stats, p => p.wickets),
    bestFielder: topPlayer(stats, p => p.catches + p.stumpings + p.runOuts), playerOfTournament: topPlayer(stats, impact)
  };
  return { rules, fixtures, tables, champion, runnerUp, stats, awards };
}

root.CV = Object.assign(CV, { tournamentView, playerOfMatch });
})(globalThis);
