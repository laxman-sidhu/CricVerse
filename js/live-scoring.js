(function (root) {
'use strict';
const CV = root.CV, { $, h, select, toast, cloud, waitOnline, share, pageUrl, params, accountButton } = CV.app;
const tid = params.get('t'), mid = params.get('m');
const HOW = {
  bowled: 'Bowled', caught: 'Caught', lbw: 'LBW', runout: 'Run out', stumped: 'Stumped', hitwicket: 'Hit wicket',
  obstructing: 'Obstructing', hittwice: 'Hit twice', hurt: 'Retired hurt', retired: 'Retired out'
};
const ON_NO_BALL = ['runout', 'obstructing', 'hittwice'], ON_WIDE = ['runout', 'stumped', 'hitwicket', 'obstructing'];
const HAS_FIELDER = ['caught', 'stumped', 'runout'], EITHER_BATTER = ['runout', 'obstructing', 'hurt', 'retired'];
const KINDS = { bat: 'Normal', wd: 'Wide', nb: 'No-ball', b: 'Bye', lb: 'Leg bye' };
const last = list => list[list.length - 1], other = side => side === 'A' ? 'B' : 'A';
let session, name, mode = 'bat', off = 'bat', busy = false, drawn = '';

async function act(job, done) {
  if (busy) return false;
  busy = true;
  try { await job(); if (done) toast(done); return true; }
  catch (err) { toast(err.message, true); return false; }
  finally { busy = false; draw(true); }
}

/* ---- Dialogs ---- */
const box = $('dialog');
const closeBox = () => box.close();
function openBox(title, ...content) {
  box.replaceChildren(h('div', { class: 'row between' }, h('h2', {}, title), h('button', { onclick: closeBox }, 'Close')), ...content);
  if (!box.open) box.showModal();
}
const choose = (title, items) => openBox(title, h('div', { class: 'choices' }, items.map(([text, pick]) =>
  h('button', { onclick: () => { closeBox(); pick(); } }, text))));

/* Used for new wickets and for correcting any earlier ball. */
function deliveryForm(S, I, start, editing, save) {
  const w = start.wicket;
  const f = {
    kind: start.kind || 'bat', runs: start.runs || 0, off: start.off || 'bat', how: w ? w.how : '',
    out: w ? w.out : I.striker, fielder: w && w.fielder || '', next: w && w.next || '',
    end: w && w.newOnStrike === false ? 'bowler' : 'striker'
  };
  const players = side => S.teams[side].players.map(p => [p.id, p.name]);
  const ways = () => [...CV.DISMISSALS.filter(how => !S.rules.bannedDismissals.includes(how)
    && (f.kind !== 'wd' || ON_WIDE.includes(how)) && (!(f.kind === 'nb' || I.freeHit) || ON_NO_BALL.includes(how))),
    ...(editing ? [] : ['hurt', 'retired'])];
  if (!editing) f.how = ways()[0];

  const paint = () => {
    if (f.how && !ways().includes(f.how)) f.how = editing ? '' : ways()[0];
    const retiring = f.how === 'hurt' || f.how === 'retired', either = EITHER_BATTER.includes(f.how);
    if (f.how && !either) { f.runs = 0; f.out = I.striker; }
    const set = key => value => { f[key] = key === 'runs' ? Number(value) : value; paint(); };
    const waiting = CV.availableBatters(S, I).map(id => [id, name(id)]);
    openBox(editing ? 'Correct this ball' : 'Wicket',
      !retiring && h('label', {}, 'Delivery', select(Object.entries(KINDS), f.kind, set('kind'))),
      !retiring && f.kind === 'nb' && h('label', {}, 'Runs came from', select([['bat', 'The bat'], ['b', 'Byes'], ['lb', 'Leg byes']], f.off, set('off'))),
      !retiring && (!f.how || either) && h('label', {}, f.how ? 'Runs completed' : f.kind === 'wd' || f.kind === 'nb' ? 'Extra runs, not counting the penalty' : 'Runs',
        select([0, 1, 2, 3, 4, 5, 6].map(n => [String(n), String(n)]), String(f.runs), set('runs'))),
      h('div', { class: 'choices' }, editing && h('button', { class: f.how ? '' : 'on', onclick: () => set('how')('') }, 'No wicket'),
        ways().map(how => h('button', { class: f.how === how ? 'on' : '', onclick: () => set('how')(how) }, HOW[how]))),
      f.how && h('div', { style: 'margin-top:12px' },
        either && I.nonStriker && h('label', {}, 'Who is leaving?', select([[I.striker, name(I.striker)], [I.nonStriker, name(I.nonStriker)]], f.out, set('out'))),
        HAS_FIELDER.includes(f.how) && h('label', {}, 'Fielder', select([['', 'Not recorded'], ...players(I.bowl)], f.fielder, set('fielder'))),
        either && !retiring && h('label', {}, 'Which end does the new batter go to?', select([['striker', "Striker's end"], ['bowler', "Bowler's end"]], f.end, set('end'))),
        waiting.length > 0 && h('label', {}, 'Next batter', select([['', 'Choose after saving'], ...waiting], f.next, set('next')))),
      h('button', {
        class: 'main', style: 'width:100%;margin-top:12px', onclick: async () => {
          const next = f.next ? { next: f.next } : {};
          const data = retiring ? { retire: { who: f.out, how: f.how === 'hurt' ? 'hurt' : 'out', ...next } } : {
            kind: f.kind, runs: f.runs, off: f.off,
            wicket: f.how ? {
              how: f.how, out: f.out, ...next, ...(HAS_FIELDER.includes(f.how) && f.fielder ? { fielder: f.fielder } : {}),
              ...(either ? { newOnStrike: f.end === 'striker' } : {})
            } : null
          };
          if (await act(() => save(data), 'Saved')) closeBox();
        }
      }, 'Save'));
  };
  paint();
}

/* ---- Corrections and other actions ---- */
const effective = () => CV.effectiveEvents(session.match.events);

function editBall(id) {
  const event = effective().find(e => e.id === id);
  const before = CV.replay({ ...session.match, events: session.match.events.filter(e => e.seq < event.seq || e.type === 'void' || e.type === 'edit') });
  deliveryForm(before, last(before.innings), event, true, data => session.edit(id, data));
}

function ballList() {
  const rows = session.state.innings.flatMap(I => [...I.overs, I.over].flatMap((o, over) =>
    o.balls.map(b => [(I.superOver ? 'Super Over' : session.state.teams[I.bat].name + ', over ' + (over + 1)) + ': ' + b.label + ' (' + name(b.striker) + ')', () => editBall(b.id)])));
  choose('Which ball needs correcting?', rows.reverse());
}

function bowlerList() {
  const rows = effective().filter(e => e.type === 'bowler' || e.type === 'innings').map((e, i) => {
    const key = e.type === 'innings' ? 'bowler' : 'player';
    const side = ['A', 'B'].find(s => session.state.teams[s].players.some(p => p.id === e[key]));
    return [(i + 1) + '. ' + name(e[key]), () => choose('Who bowled instead of ' + name(e[key]) + '?', session.state.teams[side].players.map(p =>
      [p.name, () => act(() => session.edit(e.id, { [key]: p.id }), 'Bowler corrected')]))];
  });
  choose('Which bowling spell is wrong?', rows.reverse());
}

function moreMenu() {
  const S = session.state, live = S.status === 'live', ended = !!S.result;
  const end = (outcome, winner) => () => { if (confirm('End this match now?')) act(() => session.add('end', winner ? { outcome, winner } : { outcome })); };
  choose('More', [
    ['Share live link', () => share(session.record.info.name, pageUrl('match.html', tid, mid))],
    ['View scorecard', () => { location.href = pageUrl('match.html', tid, mid); }],
    ['Correct an earlier ball', ballList],
    ['Correct a bowler', bowlerList],
    live && ['Swap batters', () => act(() => session.add('swap'), 'Batters swapped')],
    live && last(S.innings).bowler && ['Change bowler mid-over', () => choose('New bowler', S.teams[last(S.innings).bowl].players.map(p => [p.name, () => act(() => session.add('bowler', { player: p.id }))]))],
    live && ['5 penalty runs', () => choose('Which team gets 5 runs?', [['bat', S.teams[last(S.innings).bat].name], ['bowl', S.teams[last(S.innings).bowl].name]].map(([to, text]) => [text, () => act(() => session.add('penalty', { to, runs: 5 }))]))],
    !ended && S.status !== 'paused' && ['Pause match', () => act(() => session.add('pause'))],
    live && ['End innings', () => { if (confirm('End this innings now?')) act(() => session.add('endInnings')); }],
    !ended && ['End match', () => choose('How did it end?', [
      ['No result', end('noresult')], ['Abandoned', end('abandoned')],
      [S.teams.A.name + ' awarded win', end('win', 'A')], [S.teams.B.name + ' awarded win', end('win', 'B')]])]
  ].filter(Boolean));
}

function fixSync() {
  const err = session.error;
  if (err && err.code === 'other-scorer') {
    choose('Another phone is now scoring', [
      ['Score on this phone instead', () => act(() => session.takeOver())],
      ['Discard my ' + session.pending().length + ' unsent entries', () => { if (confirm('Permanently delete the unsent entries on this phone?')) act(() => session.discardPending()); }]]);
  } else if (session.status() === 'failed') {
    if (/sign in|permission/i.test(err.message + (err.code || ''))) cloud.signInHost().then(() => session.flush()).catch(e => toast(e.message, true));
    else session.flush();
  }
}

/* ---- Panels ---- */
function inningsForm(S) {
  const regular = S.innings.filter(i => !i.superOver), supers = S.innings.filter(i => i.superOver);
  let bat;
  if (S.needSuperOver) bat = !supers.length ? last(regular).bat : supers.length % 2 ? other(last(supers).bat) : last(supers).bat;
  else {
    bat = regular.length ? other(last(regular).bat) : session.record.info.batFirst || 'A';
    if (regular.filter(i => i.bat === bat).length >= S.rules.inningsPerTeam) bat = other(bat);
  }
  const pick = { striker: '', nonStriker: '', bowler: '' };
  const field = (label, key, side) => h('label', {}, label, select([['', 'Choose'], ...S.teams[side].players.map(p => [p.id, p.name])], '', value => { pick[key] = value; }));
  const R = S.rules;
  return h('section', { class: 'card' },
    h('h2', {}, S.needSuperOver ? 'Super Over: ' + S.teams[bat].name + ' to bat' : S.teams[bat].name + ' to bat'),
    !S.innings.length && h('p', { class: 'small dim' }, R.overs + ' overs · ' + (R.maxOversPerBowler ? 'max ' + R.maxOversPerBowler + ' per bowler' : 'no bowler limit')
      + ' · wide ' + R.widePenalty + ' · no-ball ' + R.noBallPenalty + (R.freeHit ? ' · free hit' : '') + (R.lastManBats ? ' · last man bats' : '')
      + (R.oneTipOneHand ? ' · one tip one hand' : '') + (R.superOver ? ' · Super Over if tied' : '')),
    field('Batter on strike', 'striker', bat), field('Other batter', 'nonStriker', bat), field('Opening bowler', 'bowler', other(bat)),
    h('button', {
      class: 'main', style: 'width:100%', onclick: () => {
        if (!pick.striker || !pick.nonStriker || !pick.bowler) return toast('Choose both batters and the bowler', true);
        act(() => session.add('innings', { bat, ...pick, ...(S.needSuperOver ? { superOver: true } : {}) }));
      }
    }, 'Start innings'));
}

function playerPicker(title, ids, type, note = () => '') {
  return h('section', { class: 'card' }, h('h2', {}, title), h('div', { class: 'choices' }, ids.map(id =>
    h('button', { onclick: () => act(() => session.add(type, { player: id })) }, name(id), h('div', { class: 'small dim' }, note(id))))));
}

function scoringPad(S, I) {
  const setMode = kind => () => { mode = mode === kind ? 'bat' : kind; off = 'bat'; draw(true); };
  const hint = {
    bat: 'Tap the runs scored', wd: 'Wide: tap any extra runs they ran, or 0', nb: 'No-ball: tap the runs scored, or 0',
    b: 'Bye: tap the runs', lb: 'Leg bye: tap the runs'
  }[mode];
  const tap = runs => () => {
    const data = { runs, kind: mode, off };
    mode = 'bat'; off = 'bat';
    if (navigator.vibrate) navigator.vibrate(15);
    act(() => session.ball(data));
  };
  return h('section', {},
    h('p', { class: 'small dim', style: 'margin:4px 0 8px' }, hint),
    mode === 'nb' && h('div', { class: 'row', style: 'margin-bottom:8px' }, [['bat', 'Off the bat'], ['b', 'Byes'], ['lb', 'Leg byes']].map(([key, text]) =>
      h('button', { class: off === key ? 'on' : '', onclick: () => { off = key; draw(true); } }, text))),
    h('div', { class: 'pad' },
      [0, 1, 2, 3, 4, 5, 6].map(n => h('button', { class: 'n' + n, disabled: n === 0 && (mode === 'b' || mode === 'lb'), onclick: tap(n) }, String(n))),
      h('button', { class: 'word wicket', onclick: () => {
        const start = { kind: mode, off };
        mode = 'bat'; off = 'bat';
        deliveryForm(S, I, start, false, data => data.retire ? session.add('retire', data.retire) : session.ball(data));
      } }, 'Wicket'),
      [['wd', 'Wide'], ['nb', 'No-ball'], ['b', 'Bye'], ['lb', 'Leg bye']].map(([kind, text]) =>
        h('button', { class: 'word' + (mode === kind ? ' on' : ''), onclick: setMode(kind) }, text))));
}

function panel(S) {
  const I = last(S.innings);
  if (S.result) return h('section', { class: 'card' }, h('h2', {}, CV.resultText(S)), h('a', { class: 'btn main', href: pageUrl('match.html', tid, mid) }, 'View full scorecard'));
  if (S.paused) return h('section', { class: 'card' }, h('h2', {}, 'Match paused'), h('button', { class: 'main', onclick: () => act(() => session.add('resume')) }, 'Resume match'));
  if (!I || I.done) return inningsForm(S);
  if (I.needBatter) return playerPicker('Next batter', CV.availableBatters(S, I), 'batter', id => I.batting[id] ? 'returning' : '');
  if (!I.bowler) {
    const seq = CV.nextSeq(session.match);
    const allowed = S.teams[I.bowl].players.map(p => p.id).filter(id => CV.tryEvent(session.match, { id: 'try', seq, type: 'bowler', player: id }).ok);
    return allowed.length ? playerPicker('Next bowler', allowed, 'bowler', id => I.bowling[id] ? CV.figures(S, I.bowling[id]) : '')
      : h('section', { class: 'card' }, h('p', {}, 'No bowler has overs left under the match rules. Use More > End innings.'));
  }
  return scoringPad(S, I);
}

function players(S) {
  const I = last(S.innings);
  if (!I || I.done) return null;
  const batter = (id, facing) => {
    const r = id && I.batting[id];
    return r && h('div', { class: 'bat' + (facing ? ' facing' : '') }, h('div', { class: 'bat-name' }, name(id)),
      h('div', {}, h('b', {}, String(r.r)), h('span', { class: 'dim' }, ' (' + r.b + ')')),
      h('div', { class: 'small dim' }, facing ? 'On strike' : r.f4 + ' fours, ' + r.f6 + ' sixes'));
  };
  const bowler = I.bowler && I.bowling[I.bowler];
  return h('section', { class: 'card' }, h('div', { class: 'batters' }, batter(I.striker, true), batter(I.nonStriker, false)),
    bowler && h('div', { class: 'line bowler' }, h('span', {}, 'Bowling: ', h('b', {}, name(I.bowler))), h('b', {}, CV.figures(S, bowler))),
    h('div', { class: 'small dim' }, 'This over: ' + I.over.runs + (I.over.runs === 1 ? ' run' : ' runs')), CV.ballStrip(I.over.balls),
    I.overs.length > 0 && h('details', {}, h('summary', { class: 'small' }, 'Previous overs'), I.overs.slice(-4).reverse().map(o => CV.ballStrip(o.balls))));
}

function drawStatus() {
  const status = session.status(), waiting = session.pending().length, pill = $('save');
  pill.textContent = {
    cloud: 'Saved to cloud', saving: 'Saving...', offline: 'Offline: ' + waiting + ' saved on phone',
    failed: 'Not uploaded: tap to fix', 'local-only': 'Saved on this phone only'
  }[status];
  pill.className = 'pill ' + status;
  pill.onclick = fixSync;
}

/* The panel is redrawn only when the match changes, so cloud updates never reset a half-filled form. */
function draw(force) {
  if (!session) return;
  drawStatus();
  const S = session.state, key = session.match.events.length + '|' + S.status;
  if (force !== true && key === drawn) return;
  const sameForm = key === drawn && (S.status === 'upcoming' || S.status === 'break');
  drawn = key;
  $('board').replaceChildren(CV.scoreboard(S));
  const now = players(S);
  $('players').replaceChildren(...(now ? [now] : []));
  if (!sameForm) $('panel').replaceChildren(panel(S));
  $('undo').disabled = !session.match.events.length;
}

async function open(takeOver) {
  $('panel').replaceChildren(h('p', {}, 'Opening match...'));
  try {
    await waitOnline(6000);
    session = await CV.ScoringSession.open({ store: await CV.app.store, cloud, tid, mid, takeOver });
  } catch (err) {
    $('panel').replaceChildren(h('section', { class: 'card' }, h('p', {}, err.message),
      h('button', { class: 'main', onclick: () => open(err.code === 'other-scorer') }, err.code === 'other-scorer' ? 'Take over scoring on this phone' : 'Try again')));
    return;
  }
  name = CV.namesOf(session.record.setup.teams);
    if (session.record.finished && !session.match.events.length) { session.close(); location.replace(pageUrl('match.html', tid, mid)); return; }
  $('title').textContent = session.record.info.name;
  $('bar').hidden = false;
  const catchUp = () => { if (cloud.online) session.reconcile().catch(() => {}); };
  session.onChange(draw);
  cloud.onOnline(catchUp);
  catchUp();
  draw(true);
}

$('undo').onclick = () => act(() => session.undo(), 'Undone');
$('edit').onclick = () => {
  const ball = last(effective().filter(e => e.type === 'ball'));
  if (ball) editBall(ball.id); else toast('No ball to edit yet', true);
};
$('more').onclick = moreMenu;

/* Keeps the screen on while scoring, where the phone supports it. */
const stayAwake = () => { if (navigator.wakeLock && !document.hidden) navigator.wakeLock.request('screen').catch(() => {}); };
document.addEventListener('visibilitychange', stayAwake);
stayAwake();
accountButton($('account'), user => { if (user && session && session.status() === 'failed') session.flush(); });
open(false);
})(globalThis);
