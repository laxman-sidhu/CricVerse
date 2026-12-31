/* Firebase connection, sign-in and database access. Permissions are enforced by
 * firebase/database.rules.json, not by this file. */
(function (root) {
'use strict';
const CV = root.CV;
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => CODE_LETTERS[b % 32]).join('');

/* Event details are stored as JSON text because Firebase drops null values. */
function packEvent({ id, seq, dev, at, ...rest }, uid) {
  return { seq, dev, at, uid, data: JSON.stringify(rest) };
}
const unpackEvent = (id, row) => ({ ...JSON.parse(row.data), id, seq: row.seq, dev: row.dev, at: row.at });

async function connectFirebase(config) {
  if (!config) throw new Error('Firebase is not configured');
  const [appApi, authApi, dbApi] = await Promise.all(['app', 'auth', 'database'].map(name => import(SDK + name + '.js')));
  const app = appApi.initializeApp(config);
  const auth = authApi.getAuth(app), db = dbApi.getDatabase(app);
  await auth.authStateReady();

  const at = path => dbApi.ref(db, path);
  const read = async path => (await dbApi.get(at(path))).val();
  const update = changes => dbApi.update(dbApi.ref(db), changes);
  const uid = () => {
    if (!auth.currentUser) throw new Error('Please sign in first');
    return auth.currentUser.uid;
  };
  const listeners = new Set();

  const cloud = {
    online: false,
    onOnline(callback) { listeners.add(callback); return () => listeners.delete(callback); },

    /* ---- Sign-in ---- */
    user: () => auth.currentUser,
    onUser: callback => authApi.onAuthStateChanged(auth, callback),
    signInHost: () => authApi.signInWithPopup(auth, new authApi.GoogleAuthProvider()),
    signInPlayer: async () => auth.currentUser || (await authApi.signInAnonymously(auth)).user,
    signOut: () => authApi.signOut(auth),

    /* ---- Live listeners. Each returns a function that stops listening. ---- */
    watch: (path, callback, onError) => dbApi.onValue(at(path), snap => callback(snap.val()), onError),
    watchEvents: (tid, mid, callback, onError) => dbApi.onValue(at(`events/${tid}/${mid}`),
      snap => callback(Object.entries(snap.val() || {}).map(([id, row]) => unpackEvent(id, row))), onError),

    /* ---- Tournaments. A standalone match uses a small tournament of its own. ---- */
    async createTournament({ rules = {}, ...info }) {
      const tid = CV.newId(), code = roomCode(), me = uid();
      await update({
        [`tournaments/${tid}`]: {
          info: { visibility: 'public', status: 'draft', ...info, joinCode: code, hostUid: me, createdAt: dbApi.serverTimestamp() },
          rules: JSON.stringify(rules)
        },
        [`codes/${code}`]: { tid, name: info.name },
        [`users/${me}/tournaments/${tid}`]: true
      });
      return { tid, code };
    },
    readTournament: tid => read(`tournaments/${tid}`),
    updateTournament: (tid, changes) => dbApi.update(at(`tournaments/${tid}`), changes),
    myTournaments: async () => Object.keys(await read(`users/${uid()}/tournaments`) || {}),

    /* ---- Joining ---- */
    findByCode: code => read(`codes/${code.trim().toUpperCase()}`),
    updateInvite: (code, invite) => dbApi.set(at(`codes/${code}`), invite), // { tid, name, teams: {teamId: name} }
    async requestToJoin(tid, code, { name, teamId = '', emoji = '', photo = '' }) {
      const me = (await cloud.signInPlayer()).uid;
      await dbApi.set(at(`joinRequests/${tid}/${me}`),
        { name: name.trim(), teamId, emoji, photo, code, status: 'pending', at: dbApi.serverTimestamp() });
      return me;
    },
    async decideJoin(tid, playerUid, request, approve) {
      const changes = { [`joinRequests/${tid}/${playerUid}/status`]: approve ? 'approved' : 'rejected' };
      if (approve) {
        const pid = CV.newId();
        changes[`members/${tid}/${playerUid}`] = { role: 'player', playerId: pid };
        changes[`tournaments/${tid}/players/${pid}`] =
          { name: request.name, teamId: request.teamId || '', emoji: request.emoji || '', photo: request.photo || '' };
      }
      await update(changes);
    },
    setRole: (tid, memberUid, role) => dbApi.update(at(`members/${tid}/${memberUid}`), { role }),

    /* ---- Matches and scoring ---- */
    saveMatch: (tid, mid, info, setup) => dbApi.update(at(`matches/${tid}/${mid}`), { info, setup: JSON.stringify(setup) }),
    async readMatch(tid, mid) {
      const row = await read(`matches/${tid}/${mid}`);
      return row && { info: row.info, setup: JSON.parse(row.setup), status: row.live ? row.live.status : 'upcoming' };
    },
    readEvents: async (tid, mid) =>
      Object.entries(await read(`events/${tid}/${mid}`) || {}).map(([id, row]) => unpackEvent(id, row)),
    readLock: (tid, mid) => read(`locks/${tid}/${mid}`),
    takeLock: (tid, mid, dev) => dbApi.set(at(`locks/${tid}/${mid}`), dev),
    /* One atomic write: the events, live score and final scorecard all succeed or all fail. */
    pushEvents(tid, mid, events, live, card) {
      const me = uid(), changes = {};
      events.forEach(e => { changes[`events/${tid}/${mid}/${e.id}`] = packEvent(e, me); });
      changes[`matches/${tid}/${mid}/live`] = live;
      changes[`results/${tid}/${mid}`] = card ? JSON.stringify(card) : null;
      return update(changes);
    },
    async readResult(tid, mid) {
      const text = await read(`results/${tid}/${mid}`);
      return text && JSON.parse(text);
    },
    async unfinishedMatches() {
      if (!auth.currentUser) return [];
      const out = [];
      for (const tid of await cloud.myTournaments()) {
        for (const [mid, m] of Object.entries(await read(`matches/${tid}`) || {})) {
          if (m.live && ['live', 'break', 'paused'].includes(m.live.status)) out.push({ tid, mid, info: m.info, live: m.live });
        }
      }
      return out;
    },

    /* ---- Clean-up. Host only, and only after an explicit confirmation in the app. ---- */
    async freeMatch(tid, mid) {
      if (!await read(`results/${tid}/${mid}`)) throw new Error('No final scorecard is saved, so ball-by-ball data was kept');
      await dbApi.remove(at(`events/${tid}/${mid}`));
    },
    async deleteTournament(tid) {
      const t = await read(`tournaments/${tid}`), changes = {};
      for (const area of ['matches', 'events', 'results', 'members', 'joinRequests', 'locks', 'private', 'tournaments']) {
        changes[`${area}/${tid}`] = null;
      }
      if (t && t.info.joinCode) changes[`codes/${t.info.joinCode}`] = null;
      changes[`users/${uid()}/tournaments/${tid}`] = null;
      await update(changes);
    }
  };

  dbApi.onValue(at('.info/connected'), snap => {
    cloud.online = snap.val() === true;
    listeners.forEach(callback => callback(cloud.online));
  });
  return cloud;
}

root.CV = Object.assign(CV, { connectFirebase });
})(globalThis);
