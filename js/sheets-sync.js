/* Builds the Google Sheets rows and sends them to Apps Script. */
(function (root) {
'use strict';
const CV = root.CV;
const SHEET_COLUMNS = {
  Tournaments: ['Name', 'Format', 'StartDate', 'EndDate', 'Ground', 'Teams', 'Overs', 'PlayersPerSide', 'Champion', 'RunnerUp', 'PlayerOfTournament', 'OrangeCap', 'PurpleCap', 'BestFielder', 'TournamentId'],
  PointsTable: ['Tournament', 'Position', 'Team', 'Played', 'Won', 'Lost', 'Tied', 'NoResult', 'Points', 'NetRunRate', 'TournamentId'],
  Matches: ['Date', 'Tournament', 'Stage', 'TeamA', 'ScoreA', 'TeamB', 'ScoreB', 'Winner', 'Result', 'PlayerOfMatch', 'Toss', 'Overs', 'Ground', 'MatchId', 'TournamentId'],
  Batting: ['Match', 'Innings', 'Team', 'Player', 'Runs', 'Balls', 'Fours', 'Sixes', 'StrikeRate', 'Dismissal', 'MatchId', 'PlayerId'],
  Bowling: ['Match', 'Innings', 'Team', 'Player', 'Overs', 'Maidens', 'Runs', 'Wickets', 'Economy', 'MatchId', 'PlayerId'],
  Squads: ['Tournament', 'Team', 'Player', 'Role', 'Captain', 'TournamentId', 'PlayerId']
};
const row = (tab, values) => Object.fromEntries(SHEET_COLUMNS[tab].map((name, i) => [name, values[i]]));
const round = (n, places) => Number(n.toFixed(places));
const HOW = { bowled: 'bowled', caught: 'caught', lbw: 'lbw', runout: 'run out', stumped: 'stumped', hitwicket: 'hit wicket', obstructing: 'obstructing the field', hittwice: 'hit the ball twice', retiredout: 'retired out' };

function matchTables(card, mid, tid, tournament = '', best = null) {
  const { teams, info, result } = card, perOver = card.rules.ballsPerOver, names = {};
  for (const side of ['A', 'B']) teams[side].players.forEach(p => { names[p.id] = p.name; });
  const overs = balls => CV.oversText(balls, perOver);
  const score = side => card.innings.filter(i => i.bat === side && !i.superOver).map(i => i.runs + '/' + i.wickets + ' (' + overs(i.legal) + ')').join(' & ');
  const outcome = { win: 'Won' + (result.margin ? ' by ' + result.margin : ''), tie: 'Tied', noresult: 'No result', abandoned: 'Abandoned' }[result.type];
  const dismissal = r => !r.out ? (r.retired ? 'retired hurt' : 'not out')
    : HOW[r.out.how] + (r.out.fielder ? ' (' + names[r.out.fielder] + ')' : '') + (r.out.bowler ? ' b ' + names[r.out.bowler] : '');
  const label = teams.A.name + ' vs ' + teams.B.name, batting = [], bowling = [];
  card.innings.forEach((I, i) => {
    const inOrder = list => Object.values(list).sort((a, b) => a.order - b.order);
    inOrder(I.batting).forEach(r => batting.push(row('Batting', [label, i + 1, teams[I.bat].name, names[r.id], r.r, r.b, r.f4, r.f6, r.b ? round(r.r * 100 / r.b, 2) : 0, dismissal(r), mid, r.id])));
    inOrder(I.bowling).forEach(r => bowling.push(row('Bowling', [label, i + 1, teams[I.bowl].name, names[r.id], overs(r.balls), r.m, r.r, r.w, r.balls ? round(r.r * perOver / r.balls, 2) : 0, mid, r.id])));
  });
  const match = row('Matches', [(info.date || '').slice(0, 10), tournament, info.stage || 'Single match', teams.A.name, score('A'), teams.B.name, score('B'),
    result.type === 'win' ? teams[result.winner].name : '', outcome, names[best] || '', info.tossWinner ? teams[info.tossWinner].name + ' chose to ' + info.tossDecision : '',
    card.rules.overs, info.ground || '', mid, tid]);
  return [['Matches', [match]], ['Batting', batting], ['Bowling', bowling]].map(([tab, rows]) => ({ tab, key: 'MatchId', id: mid, rows }));
}

function tournamentTables(tid, t, view) {
  const i = t.info, team = id => id && t.teams[id] ? t.teams[id].name : '', player = id => id && t.players && t.players[id] ? t.players[id].name : '';
  const knockout = view.fixtures.some(f => f.ko), league = view.fixtures.some(f => !f.ko);
  const format = t.groups ? 'Groups and knockouts' : knockout && league ? 'League and knockouts' : knockout ? 'Knockout' : 'League', a = view.awards;
  const standings = view.tables.flatMap(x => x.rows.map(r => row('PointsTable', [i.name + (x.group ? ' (Group ' + x.group + ')' : ''), r.position, team(r.team), r.played, r.wins, r.losses, r.ties, r.noResults, r.points, round(r.nrr, 3), tid])));
  const squads = Object.entries(t.players || {}).filter(([, p]) => team(p.teamId)).sort((x, y) => team(x[1].teamId).localeCompare(team(y[1].teamId)) || x[1].name.localeCompare(y[1].name))
    .map(([id, p]) => row('Squads', [i.name, team(p.teamId), p.name, p.role || '', t.teams[p.teamId].captain === id ? 'Yes' : '', tid, id]));
  return [['Tournaments', [row('Tournaments', [i.name, format, i.startDate || '', i.endDate || '', i.ground || '', Object.keys(t.teams || {}).length, view.rules.overs || '', view.rules.playersPerSide || '',
    team(view.champion), team(view.runnerUp), player(a.playerOfTournament), player(a.orangeCap), player(a.purpleCap), player(a.bestFielder), tid])]],
  ['PointsTable', standings], ['Squads', squads]].map(([tab, rows]) => ({ tab, key: 'TournamentId', id: tid, rows }));
}

/* Resolves only after the Sheet reports that every row was written. */
async function sendToSheets(cloud, tables) {
  const url = root.CV_CONFIG.appsScriptUrl, user = cloud.user();
  if (!url) throw new Error('Google Sheets is not connected yet');
  if (!user || !user.getIdToken) throw new Error('Sign in with Google first');
  const idToken = await user.getIdToken();
  let reply;
  try {
    // Plain text avoids a browser pre-check that Apps Script cannot answer.
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ idToken, tables }) });
    reply = await response.json();
  } catch (err) { throw new Error('Google Sheets did not answer. Check the Apps Script URL and that its access is set to Anyone.'); }
  if (!reply.ok) throw new Error(reply.error);
  if (tables.some((table, i) => reply.saved[i] !== table.rows.length)) throw new Error('Google Sheets did not save every row');
  return reply;
}

/* A short fingerprint, so a corrected match is sent again. */
function stampOf(tables) {
  let n = 5381;
  for (const ch of JSON.stringify(tables)) n = ((n * 33) ^ ch.codePointAt(0)) >>> 0;
  return n.toString(36);
}

root.CV = Object.assign(CV, { SHEET_COLUMNS, matchTables, tournamentTables, sendToSheets, stampOf });
})(globalThis);
