(function (root) {
'use strict';
const CV = root.CV;
const copy = value => value === undefined ? undefined : structuredClone(value);
const squad = s => Array.from({ length: 4 }, (_, i) => ({ id: s + (i + 1), name: s + (i + 1) }));
const SETUP = { rules: { overs: 1 }, teams: { A: { name: 'Alpha', players: squad('a') }, B: { name: 'Bravo', players: squad('b') } } };
const OPEN_A = { bat: 'A', striker: 'a1', nonStriker: 'a2', bowler: 'b1' };
const OPEN_B = { bat: 'B', striker: 'b1', nonStriker: 'b2', bowler: 'a1' };

function memoryStore() {
  const events = new Map(), matches = new Map(), kv = new Map();
  return {
    putEvents: async rows => { rows.forEach(r => events.set(r.id, copy(r))); },
    deleteEvents: async ids => { ids.forEach(id => events.delete(id)); },
    eventsFor: async mid => [...events.values()].filter(r => r.mid === mid).map(copy),
    putMatch: async r => { matches.set(r.mid, copy(r)); },
    getMatch: async mid => copy(matches.get(mid)),
    allMatches: async () => [...matches.values()].map(copy),
    get: async k => kv.get(k), set: async (k, v) => { kv.set(k, v); }
  };
}

/* Behaves like the real rules: events cannot be overwritten, and only the lock holder can write. */
function fakeCloud() {
  const listeners = new Set();
  const c = {
    online: true, events: new Map(), match: null, lock: null, live: null, card: null, loseReply: false,
    setOnline(value) { c.online = value; listeners.forEach(f => f(value)); },
    onOnline(f) { listeners.add(f); return () => listeners.delete(f); },
    saveMatch: async (t, m, info, setup) => { c.match = copy({ tid: t, mid: m, info, setup }); },
    readMatch: async () => c.match && { ...copy(c.match), status: c.live ? c.live.status : 'upcoming' },
    readEvents: async () => [...c.events.values()].map(copy),
    readLock: async () => c.lock,
    takeLock: async (t, m, dev) => { c.lock = dev; },
    unfinishedMatches: async () => c.live && c.live.status === 'live' ? [{ ...copy(c.match), live: copy(c.live) }] : [],
    pushEvents: async (t, m, events, live, card) => {
      if (events.some(e => c.events.has(e.id) || e.dev !== c.lock)) throw new Error('PERMISSION_DENIED');
      events.forEach(e => c.events.set(e.id, copy(e)));
      c.live = copy(live); c.card = copy(card);
      if (c.loseReply) { c.loseReply = false; throw new Error('Connection lost'); }
    }
  };
  return c;
}

function eq(actual, expected, what) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(what + ': expected ' + b + ', got ' + a);
}
async function until(test, what) {
  for (let i = 0; i < 200; i++) { if (test()) return; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('Timed out waiting for ' + what);
}
const synced = s => until(() => s.status() === 'cloud' && !s.flushing, 'cloud save');
const score = s => { const I = s.state.innings[s.state.innings.length - 1]; return [I.runs, I.legal]; };

async function setup(store = memoryStore(), cloud = fakeCloud()) {
  const record = await CV.createMatch({ store, tid: 't1', info: { name: 'Test' }, setup: SETUP });
  const open = (options = {}) => CV.ScoringSession.open({ store, cloud, tid: 't1', mid: record.mid, claim: false, tapGap: 0, ...options });
  return { store, cloud, open, mid: record.mid };
}

const tests = {
  async 'Every ball reaches the cloud'() {
    const { cloud, open } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await s.ball({ runs: 4 }); await s.ball({ runs: 1 }); await synced(s);
    eq([cloud.events.size, cloud.live.a], [3, '5/0 (0.2)'], 'cloud'); s.close();
  },
  async 'Offline balls queue, then sync'() {
    const { cloud, open } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await synced(s);
    cloud.setOnline(false);
    await s.ball({ runs: 4 }); await s.ball({ runs: 2 });
    eq([s.status(), s.pending().length, cloud.events.size, score(s)], ['offline', 2, 1, [6, 2]], 'offline');
    cloud.setOnline(true); await synced(s);
    eq(cloud.events.size, 3, 'after reconnecting'); s.close();
  },
  async 'A lost reply does not duplicate a ball'() {
    const { cloud, open } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await synced(s);
    cloud.loseReply = true;
    await s.ball({ runs: 4 }); await until(() => s.status() === 'failed', 'failure');
    await s.flush(); await synced(s);
    eq([cloud.events.size, score(s)], [2, [4, 1]], 'counted once'); s.close();
  },
  async 'Phone restart while offline keeps every ball'() {
    const { cloud, open } = await setup(); let s = await open();
    await s.add('innings', OPEN_A); await synced(s);
    cloud.setOnline(false); await s.ball({ runs: 3 });
    const before = JSON.stringify(s.state); s.close();
    s = await open();
    eq([JSON.stringify(s.state) === before, s.pending().length], [true, 1], 'restored');
    cloud.setOnline(true); await synced(s); eq(cloud.events.size, 2, 'synced'); s.close();
  },
  async 'A new phone restores the match from the cloud'() {
    const { cloud, open, mid } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await s.ball({ runs: 6 }); await synced(s);
    const before = JSON.stringify(s.state); s.close();
    const fresh = await CV.ScoringSession.open({ store: memoryStore(), cloud, tid: 't1', mid, claim: false, takeOver: true });
    eq(JSON.stringify(fresh.state) === before, true, 'same state'); fresh.close();
  },
  async 'Two phones cannot score at the same time'() {
    const { cloud, open, mid } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await synced(s);
    const other = { store: memoryStore(), cloud, tid: 't1', mid, claim: false };
    let code = ''; try { await CV.ScoringSession.open(other); } catch (err) { code = err.code; }
    eq(code, 'other-scorer', 'refused');
    const second = await CV.ScoringSession.open({ ...other, takeOver: true });
    await s.ball({ runs: 4 }); await until(() => s.status() === 'failed', 'conflict');
    eq([s.error.code, cloud.events.size], ['other-scorer', 1], 'old phone blocked');
    await s.discardPending(); eq([s.status(), score(s)], ['cloud', [0, 0]], 'discarded');
    s.close(); second.close();
  },
  async 'Undo and edit survive a restart'() {
    const { cloud, open } = await setup(); let s = await open();
    await s.add('innings', OPEN_A); await s.ball({ runs: 4 }); await s.ball({ runs: 6 }); await s.undo();
    await s.edit(s.match.events[1].id, { runs: 2 }); await synced(s); s.close();
    s = await open(); eq([score(s), cloud.events.size], [[2, 1], 5], 'restored'); s.close();
  },
  async 'Paused match resumes exactly'() {
    const { open } = await setup(); let s = await open();
    await s.add('innings', OPEN_A); await s.ball({ runs: 1 }); await s.add('pause'); await synced(s); s.close();
    s = await open(); eq(s.state.status, 'paused', 'status');
    await s.add('resume'); eq([s.state.status, s.state.innings[0].striker], ['live', 'a2'], 'resumed'); s.close();
  },
  async 'Completed match saves a final scorecard'() {
    const { store, cloud, open, mid } = await setup(), s = await open();
    await s.add('innings', OPEN_A); for (let i = 0; i < 6; i++) await s.ball({ runs: 0 });
    await synced(s); eq(cloud.card, null, 'no card before the end');
    await s.add('innings', OPEN_B); await s.ball({ runs: 1 }); await synced(s);
    eq([cloud.card.result.winner, cloud.card.innings.length, (await store.getMatch(mid)).finished], ['B', 2, true], 'card'); s.close();
  },
  async 'A failed phone save is not counted'() {
    const { store, open } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await synced(s);
    const real = store.putEvents; store.putEvents = async () => { throw new Error('Storage full'); };
    let message = ''; try { await s.ball({ runs: 4 }); } catch (err) { message = err.message; }
    store.putEvents = real;
    eq([message, score(s)], ['Storage full', [0, 0]], 'not counted'); s.close();
  },
  async 'Double tap records one ball'() {
    const { open } = await setup(), s = await open({ tapGap: 400 });
    await s.add('innings', OPEN_A); await Promise.all([s.ball({ runs: 1 }), s.ball({ runs: 1 })]);
    eq(score(s), [1, 1], 'one ball'); await synced(s); s.close();
  },
  async 'Unfinished match is offered for recovery'() {
    const { store, cloud, open, mid } = await setup(), s = await open();
    await s.add('innings', OPEN_A); await s.ball({ runs: 4 }); await synced(s); s.close();
    const here = await CV.findUnfinished({ store, cloud }), elsewhere = await CV.findUnfinished({ store: memoryStore(), cloud });
    eq([here.length, here[0].mid === mid, here[0].live.a, elsewhere.length], [1, true, '4/0 (0.1)', 1], 'found');
  },
  async 'Real browser storage keeps the match after reopening'() {
    const name = 'cricverse-test-' + CV.newId();
    let store = await CV.openStore(name);
    try {
      const { mid, open } = await setup(store, null); let s = await open();
      await s.add('innings', OPEN_A); await s.ball({ runs: 4 }); s.close(); store.close();
      store = await CV.openStore(name);
      s = await CV.ScoringSession.open({ store, tid: 't1', mid, claim: false });
      eq([score(s), s.status()], [[4, 1], 'local-only'], 'restored'); s.close();
    } finally { store.close(); indexedDB.deleteDatabase(name); }
  }
};

root.CV.runRecoveryTests = async () => {
  const results = [];
  for (const [name, run] of Object.entries(tests)) {
    try { await run(); results.push({ name, ok: true }); }
    catch (error) { results.push({ name, ok: false, error: error.message }); }
  }
  return results;
};
})(globalThis);
