/* Saves every scoring event on the phone first, then sends it to the cloud.
 * An event is only marked as synced after the server confirms it. */
(function (root) {
'use strict';
const CV = root.CV;

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join('');
const coded = (code, message) => Object.assign(new Error(message), { code });
const isDenied = err => /permission.?denied/i.test((err.code || '') + ' ' + err.message);
const isOver = status => status === 'completed' || status === 'abandoned';

function withTimeout(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(coded('timeout', 'The connection is too slow')), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/* IndexedDB store. Use a different name for demo data so it never mixes with real matches. */
function openStore(name = 'cricverse') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('events', { keyPath: 'id' }).createIndex('mid', 'mid');
      db.createObjectStore('matches', { keyPath: 'mid' });
      db.createObjectStore('kv');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      const run = (table, mode, work) => new Promise((done, fail) => {
        const tx = db.transaction(table, mode, { durability: 'strict' });
        let req;
        tx.oncomplete = () => done(req ? req.result : undefined);
        tx.onerror = tx.onabort = () => fail(tx.error || new Error('Could not save on this phone'));
        req = work(tx.objectStore(table));
      });
      resolve({
        putEvents: rows => run('events', 'readwrite', s => { rows.forEach(r => s.put(r)); }),
        deleteEvents: ids => run('events', 'readwrite', s => { ids.forEach(id => s.delete(id)); }),
        eventsFor: mid => run('events', 'readonly', s => s.index('mid').getAll(mid)),
        putMatch: record => run('matches', 'readwrite', s => s.put(record)),
        getMatch: mid => run('matches', 'readonly', s => s.get(mid)),
        allMatches: () => run('matches', 'readonly', s => s.getAll()),
        get: key => run('kv', 'readonly', s => s.get(key)),
        set: (key, value) => run('kv', 'readwrite', s => s.put(value, key)),
        close: () => db.close()
      });
    };
  });
}

async function deviceId(store) {
  let id = await store.get('dev');
  if (!id) { id = newId(); await store.set('dev', id); }
  return id;
}

/* Stops the same match being scored in two tabs of one browser. */
function claimMatch(mid) {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks.request('cricverse-' + mid, { ifAvailable: true }, lock => {
      if (!lock) { reject(coded('open-elsewhere', 'This match is already open in another tab')); return undefined; }
      return new Promise(release => resolve(release));
    }).catch(reject);
  });
}

function liveSnapshot(S) {
  const side = name => S.innings.filter(i => i.bat === name && !i.superOver)
    .map(i => i.runs + '/' + i.wickets + ' (' + CV.oversText(i.legal, S.rules.ballsPerOver) + ')').join(' & ');
  return { status: S.status, a: side('A'), b: side('B'), result: S.result ? JSON.stringify(S.result) : '', at: Date.now() };
}

/* Compact permanent scorecard. It stays readable after ball-by-ball data is cleared. */
function finalCard(S, info) {
  return {
    info, teams: S.teams, rules: S.rules, status: S.status, result: S.result,
    innings: S.innings.map(({ over, stand, closed, lone, needBatter, freeHit, overs, ...keep }) => ({
      ...keep,
      overs: overs.map(o => ({ bowlers: o.bowlers, runs: o.runs, balls: o.balls.map(b => b.label).join(' ') }))
    }))
  };
}

/* setup = { rules, teams }. Works offline: the match is uploaded later. */
async function createMatch({ store, tid, info, setup }) {
  const record = { mid: newId(), tid, info, setup, unsent: true, finished: false };
  await store.putMatch(record);
  return record;
}

class ScoringSession {
  /* cloud may be null for demo mode. takeOver moves scoring to this phone. */
  static async open({ store, cloud = null, tid, mid, takeOver = false, claim = true, tapGap = 400 }) {
    const release = claim ? await claimMatch(mid) : () => {};
    try {
      const dev = await deviceId(store);
      let record = await store.getMatch(mid), locked = false, reached = false;
      if (cloud && cloud.online) {
        try {
          const remote = await withTimeout(cloud.readMatch(tid, mid), 10000);
          if (remote) {
            record = { ...record, mid, tid, info: remote.info, setup: remote.setup, unsent: false, finished: isOver(remote.status) };
            await store.putMatch(record);
            const owner = await withTimeout(cloud.readLock(tid, mid), 10000);
            if (owner && owner !== dev && !takeOver) throw coded('other-scorer', 'Another phone is scoring this match');
            if (owner !== dev) await withTimeout(cloud.takeLock(tid, mid, dev), 10000);
            locked = reached = true;
          }
        } catch (err) {
          if (err.code === 'other-scorer' || !record) throw err;
        }
      }
      if (!record) throw coded('not-found', 'This match is not saved on this phone. Connect to the internet to load it.');
      const session = new ScoringSession({ store, cloud, record, dev, locked, release, tapGap });
      (await store.eventsFor(mid)).forEach(row => session.rows.set(row.id, row));
      session.rebuild();
      if (reached) await session.reconcile().catch(err => { session.error = err; });
      if (cloud) {
        session.stopWatching = cloud.onOnline(() => { session.changed(); session.flush(); });
        session.flush();
      }
      return session;
    } catch (err) { release(); throw err; }
  }

  constructor(options) {
    Object.assign(this, options, {
      rows: new Map(), listeners: new Set(), queue: Promise.resolve(),
      flushing: false, closed: false, error: null, lastBall: 0, stopWatching: () => {}
    });
  }

  onChange(callback) { this.listeners.add(callback); return () => this.listeners.delete(callback); }
  changed() { if (!this.closed) this.listeners.forEach(callback => callback(this)); }

  rebuild() {
    const events = [...this.rows.values()].map(r => r.event).sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : 1));
    this.match = { id: this.record.mid, ...this.record.setup, events };
    this.state = CV.replay(this.match);
  }

  pending() { return [...this.rows.values()].filter(r => !r.synced).sort((a, b) => a.seq - b.seq); }

  /* local-only | cloud | saving | offline | failed */
  status() {
    if (!this.cloud) return 'local-only';
    if (!this.pending().length && !this.record.unsent) return 'cloud';
    if (!this.cloud.online) return 'offline';
    return this.error ? 'failed' : 'saving';
  }

  enqueue(job) {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }

  add(type, data = {}) { return this.enqueue(() => this.append([{ ...data, type }])); }

  /* Ignores a second tap that lands too soon after the first. */
  ball(data = {}) {
    const now = Date.now();
    if (now - this.lastBall < this.tapGap) return Promise.resolve(this.state);
    this.lastBall = now;
    return this.add('ball', data);
  }

  edit(ref, patch) { return this.add('edit', { ref, patch }); }

  undo() {
    return this.enqueue(() => {
      const events = CV.undoLast(this.match, newId);
      if (!events.length) throw new Error('Nothing to undo');
      return this.append(events);
    });
  }

  async append(items) {
    let seq = CV.nextSeq(this.match), trial = this.match;
    const rows = [];
    for (const item of items) {
      const event = { ...item, id: item.id || newId(), seq: seq++, at: Date.now(), dev: this.dev };
      const check = CV.tryEvent(trial, event);
      if (!check.ok) throw new Error(check.error);
      trial = { ...trial, events: [...trial.events, event] };
      rows.push({ id: event.id, mid: this.record.mid, tid: this.record.tid, seq: event.seq, synced: false, event });
    }
    await this.store.putEvents(rows); // the score changes only if this succeeds
    rows.forEach(row => this.rows.set(row.id, row));
    this.rebuild();
    this.changed();
    this.flush();
    return this.state;
  }

  /* Merges cloud events by id, so nothing is counted twice. */
  async reconcile() {
    const { tid, mid } = this.record;
    const cloudEvents = await withTimeout(this.cloud.readEvents(tid, mid), 15000);
    const rows = cloudEvents
      .filter(e => !this.rows.has(e.id) || !this.rows.get(e.id).synced)
      .map(event => ({ id: event.id, mid, tid, seq: event.seq, synced: true, event }));
    if (!rows.length) return;
    await this.store.putEvents(rows);
    rows.forEach(row => this.rows.set(row.id, row));
    this.rebuild();
    this.changed();
  }

  async flush() {
    if (!this.cloud || this.flushing || this.closed) return;
    this.flushing = true;
    this.error = null;
    const { tid, mid } = this.record;
    try {
      while (!this.closed && this.cloud.online && (this.pending().length || this.record.unsent)) {
        this.changed();
        if (this.record.unsent) {
          await this.cloud.saveMatch(tid, mid, this.record.info, this.record.setup);
          this.record.unsent = false;
          await this.store.putMatch(this.record);
        }
        if (!this.locked) await this.confirmLock();
        const batch = this.pending().slice(0, 100);
        if (!batch.length) break;
        try {
          const card = isOver(this.state.status) ? finalCard(this.state, this.record.info) : null;
          await this.cloud.pushEvents(tid, mid, batch.map(r => r.event), liveSnapshot(this.state), card);
          const rows = batch.map(r => ({ ...r, synced: true }));
          await this.store.putEvents(rows);
          rows.forEach(row => this.rows.set(row.id, row));
        } catch (err) {
          if (!isDenied(err)) throw err;
          // Either another phone took over, or an earlier attempt already arrived.
          this.locked = false;
          await this.confirmLock();
          await this.reconcile();
          if (batch.every(r => !this.rows.get(r.id).synced)) throw err;
        }
        const finished = isOver(this.state.status) && !this.pending().length;
        if (finished !== this.record.finished) {
          this.record.finished = finished;
          await this.store.putMatch(this.record);
        }
      }
    } catch (err) {
      this.error = err;
    } finally {
      this.flushing = false;
      this.changed();
    }
  }

  async confirmLock() {
    const { tid, mid } = this.record;
    const owner = await this.cloud.readLock(tid, mid);
    if (owner && owner !== this.dev) throw coded('other-scorer', 'Another phone has taken over scoring');
    if (!owner) await this.cloud.takeLock(tid, mid, this.dev);
    this.locked = true;
  }

  /* Host or scorer choice after a conflict: take scoring back, or drop this phone's unsent balls. */
  async takeOver() {
    await this.cloud.takeLock(this.record.tid, this.record.mid, this.dev);
    this.locked = true;
    await this.reconcile();
    await this.flush();
  }
  async discardPending() {
    const ids = this.pending().map(r => r.id);
    await this.store.deleteEvents(ids);
    ids.forEach(id => this.rows.delete(id));
    this.error = null;
    this.rebuild();
    this.changed();
  }

  close() {
    this.stopWatching();
    this.closed = true;
    this.release();
  }
}

/* Matches to offer on the "Resume match" screen, from this phone and from the cloud. */
async function findUnfinished({ store, cloud = null }) {
  const found = new Map();
  for (const record of await store.allMatches()) {
    const rows = await store.eventsFor(record.mid);
    if (!rows.length) continue;
    const S = CV.replay({ id: record.mid, ...record.setup, events: rows.map(r => r.event) });
    const pending = rows.filter(r => !r.synced).length;
    if (record.finished || (isOver(S.status) && !pending)) continue;
    found.set(record.mid, {
      mid: record.mid, tid: record.tid, info: record.info, live: liveSnapshot(S), pending,
      innings: S.innings.length, lastEventAt: Math.max(...rows.map(r => r.event.at || 0))
    });
  }
  if (cloud && cloud.online) {
    for (const m of await cloud.unfinishedMatches()) {
      if (!found.has(m.mid)) found.set(m.mid, { ...m, pending: 0, lastEventAt: m.live.at });
    }
  }
  return [...found.values()].sort((a, b) => b.lastEventAt - a.lastEventAt);
}

root.CV = Object.assign(CV, { newId, openStore, createMatch, ScoringSession, findUnfinished, liveSnapshot, finalCard });
})(globalThis);
