/* Google Sheets saving and Firebase clean-up on the tournament page. */
(function (root) {
'use strict';
const CV = root.CV, { h, toast, cloud } = CV.app, { act } = CV.ui;
let sending = false, failed = false, note = '';
const isOver = t => ['completed', 'archived'].includes(t.info.status);

/* Each job is one finished match, or the tournament summary. */
function jobs({ tid, t, view }, everything) {
  const list = view.fixtures.filter(f => f.card).map(f => {
    const tables = CV.matchTables(f.card, f.mid, tid, t.info.name, f.best);
    return { path: 'fixtures/' + f.id + '/sheet', saved: f.sheet, stamp: CV.stampOf(tables), tables };
  });
  if (everything || isOver(t)) {
    const tables = CV.tournamentTables(tid, t, view);
    list.push({ path: 'info/sheet', saved: t.info.sheet, stamp: CV.stampOf(tables), tables });
  }
  return list;
}
const unsaved = context => jobs(context, false).filter(job => job.saved !== job.stamp);

async function send(context, list) {
  if (sending || !list.length) return;
  sending = true; failed = false; note = 'Saving to Google Sheets...';
  context.redraw();
  try {
    for (const job of list) {
      await CV.sendToSheets(cloud, job.tables);
      await cloud.updateTournament(context.tid, { [job.path]: job.stamp });
    }
    note = 'Last saved at ' + new Date().toLocaleTimeString();
  } catch (err) { failed = true; note = err.message; }
  sending = false;
  context.redraw();
}

function auto(context) {
  if (CV.demo || failed || sending || !root.CV_CONFIG.appsScriptUrl || !cloud.online) return;
  send(context, unsaved(context));
}

async function download({ tid, t, matches, cards }) {
  CV.downloadJson(await CV.makeBackup(cloud, tid, t, matches, cards), t.info.name);
}

async function freeUp(context) {
  if (unsaved(context).length) throw new Error('Save everything to Google Sheets first');
  await download(context);
  if (!confirm('A backup file has been downloaded. Permanently delete the ball-by-ball records from Firebase?\n\nScorecards, points tables and leaderboards will stay, but you will not be able to correct individual balls.')) return;
  for (const f of context.view.fixtures.filter(x => x.card)) await cloud.freeMatch(context.tid, f.mid);
  await cloud.updateTournament(context.tid, { 'info/freed': true });
  toast('Ball-by-ball records removed');
}

function card(context) {
  if (CV.demo) return null;
  const connected = !!root.CV_CONFIG.appsScriptUrl, waiting = connected ? unsaved(context).length : 0;
  return h('section', { class: 'card' }, h('h2', {}, 'Records'),
    h('p', { class: failed ? 'small bad' : 'small dim' }, !connected ? 'Google Sheets is not connected yet.' : note || (waiting ? waiting + ' waiting to be saved' : 'Finished matches are saved to Google Sheets.')),
    h('div', { class: 'row' },
      connected && h('button', { disabled: sending, onclick: () => send(context, jobs(context, true)) }, 'Save to Google Sheets now'),
      h('button', { onclick: () => act(() => download(context), 'Backup downloaded') }, 'Download backup'),
      connected && isOver(context.t) && !context.t.info.freed && h('button', { class: 'danger', disabled: sending || waiting > 0, onclick: () => act(() => freeUp(context)) }, 'Free up Firebase')),
    context.t.info.freed && h('p', { class: 'small dim' }, 'Ball-by-ball records have been removed. Final scorecards are kept.'));
}

CV.archive = { auto, card };
})(globalThis);
