/* Full tournament backup and restore. A restore always creates a separate copy. */
(function (root) {
'use strict';
const CV = root.CV;

async function makeBackup(cloud, tid, tournament, matches, results) {
  const events = {};
  for (const mid of Object.keys(matches)) events[mid] = await cloud.readEvents(tid, mid);
  return { app: 'CricVerse', version: 1, savedAt: new Date().toISOString(), tournament, matches, events, results };
}

function downloadJson(data, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  link.download = name.replace(/[^\w -]/g, '').trim() + ' backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/* Gives matches and events new ids, so a restored copy cannot collide with the original. */
function remapBackup(data, newId = CV.newId) {
  if (!data || data.app !== 'CricVerse' || data.version !== 1 || !data.tournament || !data.tournament.info) throw new Error('This is not a CricVerse backup file');
  const { info, rules, teams, players, groups } = data.tournament, mids = {};
  const matches = Object.entries(data.matches || {}).map(([oldMid, m]) => {
    const mid = mids[oldMid] = newId(), old = (data.events || {})[oldMid] || [], ids = new Map(old.map(e => [e.id, newId()]));
    return {
      mid, info: m.info, setup: JSON.parse(m.setup), live: m.live || null, card: (data.results || {})[oldMid] || null,
      events: old.map(e => ({ ...e, id: ids.get(e.id), ...(e.ref ? { ref: ids.get(e.ref) } : {}) }))
    };
  });
  const fixtures = Object.fromEntries(Object.entries(data.tournament.fixtures || {}).map(([id, { sheet, mid, ...f }]) => [id, { ...f, ...(mids[mid] ? { mid: mids[mid] } : {}) }]));
  const { hostUid, joinCode, createdAt, sheet, freed, ...keep } = info;
  return { info: keep, rules: JSON.parse(rules || '{}'), teams: teams || null, players: players || null, groups: groups || null, fixtures, matches };
}

async function restoreBackup(cloud, data) {
  const b = remapBackup(data), dev = 'restore-' + CV.newId();
  const { tid, code } = await cloud.createTournament({ ...b.info, name: (b.info.name + ' (restored)').slice(0, 80), rules: b.rules });
  for (const m of b.matches) {
    await cloud.saveMatch(tid, m.mid, m.info, m.setup);
    if (!m.live) continue;
    await cloud.takeLock(tid, m.mid, dev);
    for (let i = 0; i === 0 || i < m.events.length; i += 100) {
      await cloud.pushEvents(tid, m.mid, m.events.slice(i, i + 100).map(e => ({ ...e, dev })), m.live, m.card);
    }
    await cloud.takeLock(tid, m.mid, null);
  }
  await cloud.updateTournament(tid, { teams: b.teams, players: b.players, groups: b.groups, fixtures: b.fixtures });
  await cloud.updateInvite(code, { tid, name: b.info.name, teams: Object.fromEntries(Object.entries(b.teams || {}).map(([id, x]) => [id, x.name])) });
  return tid;
}

root.CV = Object.assign(CV, { makeBackup, downloadJson, remapBackup, restoreBackup });
})(globalThis);
