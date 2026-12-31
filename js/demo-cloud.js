/* Sample tournament stored only in this browser. It never connects to Firebase. */
(function (root) {
'use strict';
const CV = root.CV, KEY = 'cricverse-demo';
const TEAMS = {
  d1: ['Harbour Hawks', '🦅', ['Arjun', 'Kabir', 'Dev', 'Nikhil', 'Farhan']], d2: ['Hill Tigers', '🐯', ['Rohan', 'Sameer', 'Vikram', 'Ishaan', 'Yusuf']],
  d3: ['River Kings', '👑', ['Aditya', 'Manav', 'Joel', 'Pranav', 'Tarun']], d4: ['Metro Strikers', '⚡', ['Karan', 'Akash', 'Imran', 'Siddharth', 'Varun']]
};

function makeDemo(token) {
  let seed = 20261;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const rules = { overs: 3, playersPerSide: 5, maxOversPerBowler: 1, minBalls: 5, minBowled: 6, points: { win: 2, tie: 1, noResult: 1, loss: 0 } };
  const teams = {}, players = {}, fixtures = {}, matches = {}, events = {}, results = {};
  for (const [id, [name, emoji, names]] of Object.entries(TEAMS)) {
    teams[id] = { name, emoji, captain: id + 'p1' };
    names.forEach((n, i) => { players[id + 'p' + (i + 1)] = { name: n, teamId: id, emoji: '🏏', role: ['Batter', 'Batter', 'All-rounder', 'Wicketkeeper', 'Bowler'][i] }; });
  }

  function play(f, limit) {
    const side = id => ({ name: teams[id].name, players: Object.entries(players).filter(([, p]) => p.teamId === id).map(([pid, p]) => ({ id: pid, name: p.name })) });
    const mid = token + '-' + f.id, setup = { rules, teams: { A: side(f.a), B: side(f.b) } }, list = [];
    const info = { name: teams[f.a].name + ' vs ' + teams[f.b].name, stage: f.stage, fixtureId: f.id, aId: f.a, bId: f.b, ground: 'Sample Ground', date: new Date().toISOString(), tossWinner: 'A', tossDecision: 'bat', batFirst: 'A' };
    let S;
    for (;;) {
      S = CV.replay({ ...setup, events: list });
      const I = S.innings[S.innings.length - 1], seq = list.length + 1;
      if (S.result || seq > limit) break;
      const add = (type, data) => list.push({ id: mid + '-' + seq, seq, at: Date.now(), dev: 'demo', type, ...data });
      if (!I || I.done) {
        const bat = I ? 'B' : 'A', b = setup.teams[bat].players, w = setup.teams[bat === 'A' ? 'B' : 'A'].players;
        add('innings', { bat, striker: b[0].id, nonStriker: b[1].id, bowler: w[4].id });
      } else if (I.needBatter) add('batter', { player: CV.availableBatters(S, I)[0] });
      else if (!I.bowler) add('bowler', { player: setup.teams[I.bowl].players.map(p => p.id).filter(id => !I.bowling[id])[0] });
      else {
        const r = random();
        if (r < 0.1 && !I.freeHit) add('ball', { runs: 0, wicket: r < 0.05 ? { how: 'bowled', out: I.striker } : { how: 'caught', out: I.striker, fielder: setup.teams[I.bowl].players[1].id } });
        else if (r < 0.15) add('ball', { runs: 0, kind: 'wd' });
        else add('ball', { runs: r < 0.4 ? 0 : r < 0.7 ? 1 : r < 0.8 ? 2 : r < 0.92 ? 4 : 6 });
      }
    }
    fixtures[f.id].mid = mid;
    matches[mid] = { info, setup: JSON.stringify(setup), live: CV.liveSnapshot(S) };
    events[mid] = Object.fromEntries(list.map(e => [e.id, e]));
    if (S.result) results[mid] = JSON.stringify(CV.finalCard(S, info));
  }

  const plan = CV.leaguePlusKnockout(Object.keys(TEAMS), 2);
  plan.forEach(({ id, ...f }, order) => { fixtures[id] = { ...f, order, ko: id[0] === 'K', date: '' }; });
  plan.slice(0, 5).forEach((f, i) => play(f, i < 4 ? Infinity : 14));
  const info = { name: 'Sample Cup', emoji: '🏆', description: 'Sample data for exploring CricVerse.', ground: 'Sample Ground', ballType: 'Tennis', visibility: 'public', status: 'live', kind: 'tournament', hostUid: 'demo-host', joinCode: 'SAMPLE' };
  return { tournaments: { demo: { info, rules: JSON.stringify(rules), teams, players, fixtures } }, matches: { demo: matches }, events: { demo: events }, results: { demo: results } };
}

function demoCloud() {
  let tree = JSON.parse(localStorage.getItem(KEY) || 'null') || makeDemo('demo' + CV.newId().slice(0, 6));
  const copy = value => value === undefined || value === null ? null : JSON.parse(JSON.stringify(value));
  const keys = path => path.split('/').filter(Boolean), watchers = new Set();
  const get = path => copy(keys(path).reduce((node, key) => node === undefined || node === null ? undefined : node[key], tree));
  const store = () => localStorage.setItem(KEY, JSON.stringify(tree));
  const set = changes => {
    for (const [path, value] of Object.entries(changes)) {
      const steps = keys(path), end = steps.pop();
      const node = steps.reduce((n, key) => n[key] || (n[key] = {}), tree);
      if (value === null) delete node[end]; else node[end] = copy(value);
    }
    store();
    watchers.forEach(w => setTimeout(() => { if (watchers.has(w)) w.callback(get(w.path)); }));
  };
  store();
  const watch = (path, callback) => {
    const w = { path, callback };
    watchers.add(w);
    setTimeout(() => { if (watchers.has(w)) callback(get(path)); });
    return () => watchers.delete(w);
  };
  const user = { uid: 'demo-host', isAnonymous: false }, off = async () => { throw new Error('This is not available in the demo'); };
  return {
    online: true, onOnline: () => () => {}, user: () => user, onUser: callback => { setTimeout(() => callback(user)); return () => {}; },
    signInHost: async () => {}, signInPlayer: async () => user, signOut: off, watch,
    watchEvents: (tid, mid, callback) => watch('events/' + tid + '/' + mid, value => callback(Object.values(value || {}))),
    readTournament: async tid => get('tournaments/' + tid), myTournaments: async () => ['demo'], createTournament: off, updateInvite: async () => {},
    updateTournament: async (tid, changes) => set(Object.fromEntries(Object.entries(changes).map(([key, value]) => ['tournaments/' + tid + '/' + key, value]))),
    findByCode: async () => null, requestToJoin: off, decideJoin: off, setRole: off, unfinishedMatches: async () => [], freeMatch: off,
    saveMatch: async (tid, mid, info, setup) => set({ ['matches/' + tid + '/' + mid + '/info']: info, ['matches/' + tid + '/' + mid + '/setup']: JSON.stringify(setup) }),
    readMatch: async (tid, mid) => { const m = get('matches/' + tid + '/' + mid); return m && { info: m.info, setup: JSON.parse(m.setup), status: m.live ? m.live.status : 'upcoming' }; },
    readEvents: async (tid, mid) => Object.values(get('events/' + tid + '/' + mid) || {}),
    readLock: async (tid, mid) => get('locks/' + tid + '/' + mid), takeLock: async (tid, mid, dev) => set({ ['locks/' + tid + '/' + mid]: dev }),
    pushEvents: async (tid, mid, events, live, card) => set({
      ...Object.fromEntries(events.map(e => ['events/' + tid + '/' + mid + '/' + e.id, e])),
      ['matches/' + tid + '/' + mid + '/live']: live, ['results/' + tid + '/' + mid]: card ? JSON.stringify(card) : null
    }),
    readResult: async (tid, mid) => JSON.parse(get('results/' + tid + '/' + mid)),
    deleteTournament: async () => localStorage.removeItem(KEY)
  };
}

/* Called only by the demo pages, before app.js. */
function useDemo() {
  const open = CV.openStore;
  CV.demo = true;
  CV.openStore = () => open('cricverse-demo');
  CV.connectFirebase = async () => demoCloud();
}

root.CV = Object.assign(CV, { makeDemo, useDemo });
})(globalThis);
