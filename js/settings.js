(function (root) {
'use strict';
const CV = root.CV, { $, h, select, toast, cloud, accountButton } = CV.app, { act } = CV.ui, config = root.CV_CONFIG;
let user = null, sheets = config.appsScriptUrl ? 'Not tested' : 'Not connected';

function drawStatus() {
  const line = (label, value, good) => h('div', { class: 'line' }, h('span', {}, label), h('span', { class: good ? 'strike' : 'dim' }, value));
  $('status').replaceChildren(line('Internet', navigator.onLine ? 'Connected' : 'Offline', navigator.onLine), line('Firebase', cloud.online ? 'Connected' : config.firebase ? 'Not connected' : 'Not configured', cloud.online),
    line('Signed in', user ? user.email : 'No', !!user), line('Google Sheets', sheets, sheets === 'Working'));
}

function once(path) {
  return new Promise((resolve, reject) => {
    let stop = null, got = false;
    stop = cloud.watch(path, value => { got = true; resolve(value); if (stop) stop(); }, reject);
    if (got) stop();
  });
}

async function drawBackups() {
  if (!user) { $('backups').replaceChildren(h('p', { class: 'dim' }, 'Sign in to back up or restore.')); return; }
  const list = (await Promise.all((await cloud.myTournaments()).map(async tid => ({ tid, t: await cloud.readTournament(tid).catch(() => null) })))).filter(x => x.t);
  $('backups').replaceChildren(...(list.length ? list.map(({ tid, t }) => h('div', { class: 'line' }, h('span', {}, t.info.name), h('button', {
    onclick: () => act(async () => {
      const results = Object.fromEntries(Object.entries(await once('results/' + tid) || {}).map(([mid, text]) => [mid, JSON.parse(text)]));
      CV.downloadJson(await CV.makeBackup(cloud, tid, t, await once('matches/' + tid) || {}, results), t.info.name);
    }, 'Backup downloaded')
  }, 'Download'))) : [h('p', { class: 'dim' }, 'Nothing to back up yet.')]));
}

$('testSheets').onclick = () => act(async () => {
  try {
    const reply = await CV.sendToSheets(cloud, []), missing = Object.keys(CV.SHEET_COLUMNS).filter(tab => !reply.tabs.includes(tab));
    if (missing.length) throw new Error('These tabs are missing: ' + missing.join(', '));
    sheets = 'Working';
  } catch (err) { sheets = 'Not working'; throw err; } finally { drawStatus(); }
}, 'Google Sheets is working');

$('singles').onclick = () => act(async () => {
  if (!user) throw new Error('Sign in with Google first');
  let count = 0;
  for (const tid of await cloud.myTournaments()) {
    const t = await cloud.readTournament(tid);
    if (!t || t.info.kind !== 'single') continue;
    for (const [mid, text] of Object.entries(await once('results/' + tid) || {})) {
      const card = JSON.parse(text);
      await CV.sendToSheets(cloud, CV.matchTables(card, mid, tid, '', CV.playerOfMatch(card)));
      count++;
    }
  }
  toast(count + ' single matches saved');
});

$('restore').onchange = () => act(async () => {
  const file = $('restore').files[0];
  $('restore').value = '';
  if (!file) return;
  if (!user) throw new Error('Sign in with Google first');
  let data;
  try { data = JSON.parse(await file.text()); } catch (err) { throw new Error('This is not a CricVerse backup file'); }
  toast('Restoring...');
  location.href = 'tournament.html?t=' + await CV.restoreBackup(cloud, data);
});

const theme = select([['dark', 'Dark'], ['light', 'Light']], document.documentElement.dataset.theme, value => {
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem('cricverse-theme', value); } catch (err) { toast('This browser cannot remember the theme', true); }
});
$('theme').append(theme);
if (config.sheetId) $('sheetLink').append(h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(config.sheetId) }, 'Open Google Sheet'));
addEventListener('online', drawStatus); addEventListener('offline', drawStatus);
cloud.onOnline(drawStatus);
accountButton($('account'), current => { user = current; drawStatus(); drawBackups().catch(err => toast(err.message, true)); });
drawStatus();
})(globalThis);
