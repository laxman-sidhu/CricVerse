(function (root) {
'use strict';
const CV = root.CV;
function eq(actual, expected, what) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(what + ': expected ' + b + ', got ' + a);
}
function sample() {
  const data = CV.makeDemo('test'), t = data.tournaments.demo, matches = data.matches.demo;
  const cards = Object.fromEntries(Object.entries(data.results.demo).map(([mid, text]) => [mid, JSON.parse(text)]));
  const events = Object.fromEntries(Object.entries(data.events.demo).map(([mid, list]) => [mid, Object.values(list)]));
  return { t, matches, cards, events, view: CV.tournamentView(t, cards, matches) };
}
const run = (match, events) => CV.replay({ ...JSON.parse(match.setup), events });

const tests = {
  'Demo matches follow the scoring rules'() {
    const { matches, cards, events } = sample();
    for (const mid of Object.keys(matches)) eq(run(matches[mid], events[mid]).rejected, [], mid);
    eq([Object.keys(matches).length, Object.keys(cards).length], [5, 4], 'matches and results');
  },
  'Google Sheets rows match the tab headings'() {
    const { t, cards, view } = sample(), [mid, card] = Object.entries(cards)[0];
    const tables = [...CV.matchTables(card, mid, 'demo', t.info.name), ...CV.tournamentTables('demo', t, view)];
    for (const table of tables) for (const row of table.rows) eq(Object.keys(row), CV.SHEET_COLUMNS[table.tab], table.tab);
    eq(tables.filter(x => ['Matches', 'PointsTable', 'Squads'].includes(x.tab)).map(x => x.rows.length), [1, 4, 20], 'row counts');
  },
  'Google Sheets batting adds up to the team score'() {
    const [mid, card] = Object.entries(sample().cards)[0], batting = CV.matchTables(card, mid, 'demo')[1].rows;
    card.innings.forEach((I, i) => {
      const extras = Object.values(I.extras).reduce((a, b) => a + b, 0);
      eq(batting.filter(r => r.Innings === i + 1).reduce((sum, r) => sum + r.Runs, extras), I.runs, 'innings ' + (i + 1));
    });
  },
  'Backup and restore keep the score and undo history'() {
    const { t, matches, cards, events } = sample(), mid = Object.keys(matches)[4];
    events[mid].push({ id: 'undo', seq: 99, type: 'void', ref: events[mid][events[mid].length - 1].id });
    const before = run(matches[mid], events[mid]);
    const copy = CV.remapBackup(JSON.parse(JSON.stringify({ app: 'CricVerse', version: 1, tournament: t, matches, events, results: cards })));
    const after = CV.replay({ ...copy.matches[4].setup, events: copy.matches[4].events });
    eq([after.innings[0].runs, after.innings[0].legal, after.rejected], [before.innings[0].runs, before.innings[0].legal, []], 'score');
    eq([copy.fixtures.L5.mid === copy.matches[4].mid, copy.matches[4].mid === mid, copy.info.hostUid === undefined], [true, false, true], 'new ids');
  }
};

const earlier = CV.runTests;
CV.runTests = () => [...earlier(), ...Object.entries(tests).map(([name, test]) => {
  try { test(); return { name, ok: true }; }
  catch (error) { return { name, ok: false, error: error.message }; }
})];
})(globalThis);
