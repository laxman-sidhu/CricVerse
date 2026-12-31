/* CricVerse scoring engine.
 * A match is a list of events. The score is never stored as an editable total:
 * replay(match) rebuilds everything from the events, so undo and corrections
 * always recalculate every dependent figure.
 *
 * Event: { id, seq, type, ... }
 *  innings    { bat:'A'|'B', striker, nonStriker, bowler, superOver? }
 *  ball       { runs, kind:'bat'|'wd'|'nb'|'b'|'lb', off?:'bat'|'b'|'lb', boundary?, wicket? }
 *             wicket: { how, out, fielder?, next?, newOnStrike? }
 *             runs excludes the wide/no-ball penalty. "off" applies to no-balls.
 *  bowler     { player }      batter  { player }
 *  retire     { who, how:'hurt'|'out', next? }
 *  penalty    { to:'bat'|'bowl', runs }
 *  swap, endInnings, pause, resume
 *  end        { outcome:'abandoned'|'noresult'|'tie'|'win', winner? }
 *  void       { ref }         cancels an event (undo)
 *  edit       { ref, patch }  corrects an event
 */
(function (root) {
'use strict';

const DEFAULT_RULES = {
  overs: 20, ballsPerOver: 6, inningsPerTeam: 1,
  widePenalty: 1, noBallPenalty: 1, wideIsLegal: false, noBallIsLegal: false,
  freeHit: true, maxOversPerBowler: null, maxConsecutiveOvers: 1,
  lastManBats: false, retiredHurtReturns: true, bannedDismissals: [],
  superOver: false, allOutCountsFullOvers: true, oneTipOneHand: false,
  points: { win: 2, tie: 1, noResult: 1, loss: 0 }
};

const DISMISSALS = ['bowled','caught','lbw','runout','stumped','hitwicket','obstructing','hittwice'];
const BOWLER_CREDIT = ['bowled','caught','lbw','stumped','hitwicket'];
const STRIKER_ONLY = [...BOWLER_CREDIT, 'hittwice'];
const OUT_ON_NO_BALL = ['runout','obstructing','hittwice'];
const OUT_ON_WIDE = ['runout','stumped','hitwicket','obstructing'];

const last = list => list[list.length - 1];
const otherSide = side => side === 'A' ? 'B' : 'A';

/* Drops duplicate ids, orders by seq, then applies undo and edit events. */
function effectiveEvents(raw) {
  const seen = new Set(), list = [];
  for (const e of raw) {
    if (!e || !e.id || seen.has(e.id)) continue;
    seen.add(e.id); list.push(e);
  }
  list.sort((a, b) => a.seq - b.seq);
  const voided = new Set(list.filter(e => e.type === 'void').map(e => e.ref));
  const patches = new Map();
  for (const e of list) {
    if (e.type === 'edit' && !voided.has(e.id)) {
      patches.set(e.ref, { ...patches.get(e.ref), ...e.patch });
    }
  }
  return list
    .filter(e => e.type !== 'void' && e.type !== 'edit' && !voided.has(e.id))
    .map(e => patches.has(e.id)
      ? { ...e, ...patches.get(e.id), id: e.id, seq: e.seq, type: e.type } : e);
}

const inSquad = (S, side, id) => S.teams[side].players.some(p => p.id === id);

function batRec(I, id) {
  return I.batting[id] || (I.batting[id] =
    { id, order: Object.keys(I.batting).length + 1, r: 0, b: 0, f4: 0, f6: 0, out: null, retired: false });
}
function bowlRec(I, id) {
  return I.bowling[id] || (I.bowling[id] =
    { id, order: Object.keys(I.bowling).length + 1, balls: 0, m: 0, r: 0, w: 0, wd: 0, nb: 0 });
}
const newOver = bowler => ({ bowlers: bowler ? [bowler] : [], conceded: 0, runs: 0, legal: 0, balls: [] });

function availableBatters(S, I) {
  return S.teams[I.bat].players.map(p => p.id).filter(id => {
    if (id === I.striker || id === I.nonStriker) return false;
    const rec = I.batting[id];
    return !rec || (!rec.out && (!rec.retired || S.rules.retiredHurtReturns));
  });
}

function sideTotal(S, side) {
  return S.innings.filter(i => !i.superOver && i.bat === side).reduce((sum, i) => sum + i.runs, 0);
}

function targetOf(S, I) {
  if (I.superOver) {
    const supers = S.innings.filter(i => i.superOver), at = supers.indexOf(I);
    return at % 2 ? supers[at - 1].runs + 1 : null;
  }
  const regular = S.innings.filter(i => !i.superOver);
  if (regular.indexOf(I) !== S.rules.inningsPerTeam * 2 - 1) return null;
  return sideTotal(S, I.bowl) - (sideTotal(S, I.bat) - I.runs) + 1;
}

/* Returns a reason string if the event is not allowed, otherwise null. */
function check(S, e) {
  const R = S.rules, I = last(S.innings);
  if (S.result) return 'The match is over';
  if (e.type === 'end') {
    if (!['abandoned','noresult','tie','win'].includes(e.outcome)) return 'Unknown match outcome';
    return e.outcome === 'win' && !S.teams[e.winner] ? 'Choose the winning team' : null;
  }
  if (e.type === 'resume') return S.paused ? null : 'The match is not paused';
  if (S.paused) return 'Resume the match first';
  if (e.type === 'pause') return null;

  if (e.type === 'innings') {
    if (!S.teams[e.bat]) return 'Choose the batting team';
    if (I && !I.done) return 'Finish the current innings first';
    if (!!e.superOver !== S.needSuperOver) return S.needSuperOver ? 'A Super Over is needed' : 'No Super Over is due';
    if (e.superOver) {
      const supers = S.innings.filter(i => i.superOver);
      if (supers.length % 2 && last(supers).bat === e.bat) return 'The other team bats next';
    } else if (S.innings.filter(i => i.bat === e.bat).length >= R.inningsPerTeam) {
      return 'That team has no innings left';
    }
    if (e.striker === e.nonStriker) return 'Choose two different openers';
    if (!inSquad(S, e.bat, e.striker) || !inSquad(S, e.bat, e.nonStriker)) return 'Opener is not in the batting side';
    return inSquad(S, otherSide(e.bat), e.bowler) ? null : 'Bowler is not in the bowling side';
  }

  if (!I || I.done) return 'No innings in progress';

  switch (e.type) {
    case 'ball': {
      if (I.needBatter) return 'Choose the next batter';
      if (!I.bowler) return 'Choose the bowler';
      const kind = e.kind || 'bat', runs = e.runs || 0;
      if (!['bat','wd','nb','b','lb'].includes(kind)) return 'Unknown delivery type';
      if (!Number.isInteger(runs) || runs < 0 || runs > 12) return 'Runs must be a whole number from 0 to 12';
      if ((kind === 'b' || kind === 'lb') && !runs) return 'Byes and leg byes need at least one run';
      const w = e.wicket;
      if (!w) return null;
      if (!DISMISSALS.includes(w.how)) return 'Unknown dismissal';
      if (R.bannedDismissals.includes(w.how)) return 'That dismissal is switched off in the match rules';
      if (w.out !== I.striker && w.out !== I.nonStriker) return 'That batter is not at the crease';
      if (STRIKER_ONLY.includes(w.how) && w.out !== I.striker) return 'Only the striker can be out that way';
      if ((kind === 'nb' || I.freeHit) && !OUT_ON_NO_BALL.includes(w.how)) return 'Not out: no-ball or free hit';
      if (kind === 'wd' && !OUT_ON_WIDE.includes(w.how)) return 'Not out that way on a wide';
      if (BOWLER_CREDIT.includes(w.how) && runs) return 'No runs can be completed with that dismissal';
      if (w.fielder && !inSquad(S, I.bowl, w.fielder)) return 'Fielder is not in the fielding side';
      return w.next && !availableBatters(S, I).includes(w.next) ? 'Next batter is not available' : null;
    }
    case 'bowler': {
      if (!inSquad(S, I.bowl, e.player)) return 'Bowler is not in the bowling side';
      if (I.over.balls.length || I.superOver) return null;
      const rec = I.bowling[e.player];
      if (R.maxOversPerBowler && rec && rec.balls >= R.maxOversPerBowler * R.ballsPerOver) return 'Bowler has used all their overs';
      let run = 0;
      for (let k = I.overs.length - 1; k >= 0 && I.overs[k].bowlers.includes(e.player); k--) run++;
      return run >= R.maxConsecutiveOvers ? 'Bowler cannot bowl another consecutive over' : null;
    }
    case 'batter':
      if (!I.needBatter) return 'No batter is needed';
      return availableBatters(S, I).includes(e.player) ? null : 'Batter is not available';
    case 'retire':
      if (e.who !== I.striker && e.who !== I.nonStriker) return 'That batter is not at the crease';
      if (!['hurt','out'].includes(e.how)) return 'Choose retired hurt or retired out';
      return e.next && !availableBatters(S, I).includes(e.next) ? 'Next batter is not available' : null;
    case 'penalty':
      if (!['bat','bowl'].includes(e.to)) return 'Choose which team receives the penalty runs';
      return Number.isInteger(e.runs) && e.runs > 0 ? null : 'Penalty runs must be a positive whole number';
    case 'swap': case 'endInnings': return null;
    default: return 'Unknown event type';
  }
}

function swapEnds(I) {
  if (!I.lone) [I.striker, I.nonStriker] = [I.nonStriker, I.striker];
}

function fillBatter(I, id) {
  if (I.striker === null) I.striker = id; else I.nonStriker = id;
  batRec(I, id).retired = false;
  I.stand.batters.push(id);
}

/* Clears the departing batter's place and starts a new partnership. */
function vacate(I, id, newOnStrike) {
  const survivor = id === I.striker ? I.nonStriker : I.striker;
  if (typeof newOnStrike === 'boolean') {
    I.striker = newOnStrike ? null : survivor;
    I.nonStriker = newOnStrike ? survivor : null;
  } else if (id === I.striker) I.striker = null;
  else I.nonStriker = null;
  I.partnerships.push(I.stand);
  I.stand = { batters: survivor ? [survivor] : [], runs: 0, balls: 0 };
}

function recordWicket(I, id, how, extra) {
  batRec(I, id).out = { how, ...extra };
  I.wickets++;
  I.fow.push({ wicket: I.wickets, score: I.runs, balls: I.legal, player: id });
}

function ballLabel(e, penalty) {
  const kind = e.kind || 'bat', runs = e.runs || 0;
  const text = kind === 'bat' ? String(runs)
    : kind === 'wd' ? (penalty + runs) + 'wd'
    : kind === 'nb' ? 'nb' + (runs ? '+' + runs + (e.off && e.off !== 'bat' ? e.off : '') : '')
    : runs + kind;
  return e.wicket ? (text === '0' ? 'W' : text + 'W') : text;
}

function applyBall(S, I, e) {
  const R = S.rules, kind = e.kind || 'bat', runs = e.runs || 0;
  const off = kind === 'nb' ? (e.off || 'bat') : kind;
  const penalty = kind === 'wd' ? R.widePenalty : kind === 'nb' ? R.noBallPenalty : 0;
  const legal = kind === 'wd' ? R.wideIsLegal : kind === 'nb' ? R.noBallIsLegal : true;
  const total = penalty + runs;
  const striker = batRec(I, I.striker), bowler = bowlRec(I, I.bowler);

  I.runs += total;
  if (kind !== 'wd') { striker.b++; I.stand.balls++; }
  if (off === 'bat') {
    striker.r += runs;
    if (e.boundary !== false && runs === 4) striker.f4++;
    if (e.boundary !== false && runs === 6) striker.f6++;
  }
  if (kind === 'wd') { I.extras.wd += total; bowler.wd++; }
  if (kind === 'nb') { I.extras.nb += penalty; bowler.nb++; }
  if (off === 'b' || off === 'lb') I.extras[off] += runs;

  // Byes and leg byes are never charged to the bowler, even off a no-ball.
  const conceded = off === 'b' || off === 'lb' ? penalty : total;
  bowler.r += conceded;
  I.over.conceded += conceded;
  I.over.runs += total;
  I.stand.runs += total;
  if (legal) { I.legal++; I.over.legal++; bowler.balls++; }
  I.over.balls.push({ id: e.id, label: ballLabel(e, penalty), runs: total, bowler: I.bowler, striker: I.striker });

  if (kind === 'nb') I.freeHit = !!R.freeHit;
  else if (kind !== 'wd') I.freeHit = false;

  if (runs % 2) swapEnds(I);

  if (e.wicket) {
    const w = e.wicket;
    const credited = BOWLER_CREDIT.includes(w.how);
    recordWicket(I, w.out, w.how, { fielder: w.fielder || null, bowler: credited ? I.bowler : null });
    if (credited) bowler.w++;
    // A batter out caught is always replaced at the striker's end (current Laws).
    // For run-outs the scorer states which end the new batter takes.
    vacate(I, w.out, STRIKER_ONLY.includes(w.how) ? undefined : w.newOnStrike);
    if (w.next) fillBatter(I, w.next);
  }

  if (I.over.legal >= R.ballsPerOver) {
    if (I.over.conceded === 0 && I.over.bowlers.length === 1) bowler.m++;
    I.overs.push(I.over);
    I.over = newOver();
    I.bowler = null;
    swapEnds(I);
  }
}

function apply(S, e) {
  const I = last(S.innings);
  switch (e.type) {
    case 'innings': {
      const bonus = e.superOver ? 0 : S.carry[e.bat];
      if (!e.superOver) S.carry[e.bat] = 0;
      const N = {
        bat: e.bat, bowl: otherSide(e.bat), superOver: !!e.superOver,
        maxBalls: (e.superOver ? 1 : S.rules.overs) * S.rules.ballsPerOver,
        runs: bonus, wickets: 0, legal: 0, extras: { wd: 0, nb: 0, b: 0, lb: 0, p: bonus },
        striker: e.striker, nonStriker: e.nonStriker, bowler: e.bowler,
        batting: {}, bowling: {}, overs: [], over: newOver(e.bowler),
        stand: { batters: [e.striker, e.nonStriker], runs: 0, balls: 0 },
        partnerships: [], fow: [], freeHit: false, lone: false, needBatter: false, done: null
      };
      batRec(N, e.striker); batRec(N, e.nonStriker); bowlRec(N, e.bowler);
      S.innings.push(N);
      break;
    }
    case 'ball': applyBall(S, I, e); break;
    case 'bowler':
      I.bowler = e.player;
      if (!I.over.balls.length) I.over.bowlers = [e.player];
      else if (!I.over.bowlers.includes(e.player)) I.over.bowlers.push(e.player);
      bowlRec(I, e.player);
      break;
    case 'batter': fillBatter(I, e.player); break;
    case 'retire':
      if (e.how === 'out') recordWicket(I, e.who, 'retiredout', { fielder: null, bowler: null });
      else batRec(I, e.who).retired = true;
      vacate(I, e.who);
      if (e.next) fillBatter(I, e.next);
      break;
    case 'penalty': {
      if (e.to === 'bat') { I.runs += e.runs; I.extras.p += e.runs; I.stand.runs += e.runs; break; }
      const earlier = S.innings.filter(i => i.bat === I.bowl && i.superOver === I.superOver);
      if (earlier.length) { last(earlier).runs += e.runs; last(earlier).extras.p += e.runs; }
      else S.carry[I.bowl] += e.runs;
      break;
    }
    case 'swap': swapEnds(I); break;
    case 'endInnings': I.done = 'declared'; break;
    case 'pause': S.paused = true; break;
    case 'resume': S.paused = false; break;
    case 'end':
      S.result = { type: e.outcome, winner: e.outcome === 'win' ? e.winner : null, margin: e.note || '' };
      break;
  }
}

function settle(S) {
  const I = last(S.innings);
  if (I && !I.closed) {
    I.needBatter = false;
    if (!I.done) {
      const target = targetOf(S, I);
      if (target !== null && I.runs >= target) I.done = 'chased';
      else if (I.superOver && I.wickets >= 2) I.done = 'allout';
      else if (I.striker === null || (I.nonStriker === null && !I.lone)) {
        const survivor = I.striker || I.nonStriker;
        if (availableBatters(S, I).length) I.needBatter = true;
        else if (S.rules.lastManBats && survivor) {
          I.striker = survivor; I.nonStriker = null; I.lone = true;
        } else I.done = 'allout';
      }
      if (!I.done && I.legal >= I.maxBalls) I.done = 'overs';
    }
    if (I.done) {
      I.closed = true; I.needBatter = false;
      if (I.over.balls.length) { I.overs.push(I.over); I.over = newOver(); }
      I.partnerships.push({ ...I.stand, unbroken: true });
    }
  }
  if (!S.result) decide(S);
  S.status = S.result ? (S.result.type === 'abandoned' ? 'abandoned' : 'completed')
    : S.paused ? 'paused' : !I ? 'upcoming' : I.done ? 'break' : 'live';
}

function decide(S) {
  const R = S.rules, I = last(S.innings);
  S.needSuperOver = false;
  if (!I) return;
  const win = (winner, margin) => { S.result = { type: 'win', winner, margin }; };
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const supers = S.innings.filter(i => i.superOver);
  if (supers.length) {
    if (I.done && supers.length % 2 === 0) {
      const first = supers[supers.length - 2];
      if (I.runs !== first.runs) return win(I.runs > first.runs ? I.bat : first.bat, 'Super Over');
    }
    S.needSuperOver = true;
    return;
  }
  if (!I.done) return;
  const count = S.innings.length;
  if (R.inningsPerTeam === 2 && count === 3) {
    const twice = S.innings.filter(i => i.bat === 'A').length === 2 ? 'A' : 'B';
    const lead = sideTotal(S, otherSide(twice)) - sideTotal(S, twice);
    if (lead > 0) win(otherSide(twice), 'an innings and ' + plural(lead, 'run'));
    return;
  }
  if (count < R.inningsPerTeam * 2) return;
  const diff = sideTotal(S, I.bat) - sideTotal(S, I.bowl);
  if (diff > 0) {
    const limit = S.teams[I.bat].players.length - (R.lastManBats ? 0 : 1);
    win(I.bat, plural(limit - I.wickets, 'wicket'));
  } else if (diff < 0) win(I.bowl, plural(-diff, 'run'));
  else if (R.superOver) S.needSuperOver = true;
  else S.result = { type: 'tie', winner: null, margin: '' };
}

function replay(match) {
  const S = {
    rules: { ...DEFAULT_RULES, ...match.rules }, teams: match.teams, innings: [],
    status: 'upcoming', paused: false, result: null, needSuperOver: false,
    carry: { A: 0, B: 0 }, rejected: []
  };
  for (const e of effectiveEvents(match.events || [])) {
    const reason = check(S, e);
    if (reason) { S.rejected.push({ id: e.id, reason }); continue; }
    apply(S, e);
    settle(S);
  }
  return S;
}

/* Tests an event before saving it. Also catches a correction that would
 * make a later delivery invalid. */
function tryEvent(match, event) {
  const before = new Set(replay(match).rejected.map(x => x.id));
  const state = replay({ ...match, events: [...(match.events || []), event] });
  const problem = state.rejected.find(x => !before.has(x.id));
  return problem ? { ok: false, error: problem.reason, eventId: problem.id } : { ok: true, state };
}

/* Undo returns void events to append. Batter and bowler choices made after
 * the last delivery are undone with it. Nothing is deleted. */
function undoLast(match, makeId) {
  const list = effectiveEvents(match.events || []).filter(e => e.type !== 'pause' && e.type !== 'resume');
  let seq = nextSeq(match);
  const out = [];
  for (let k = list.length - 1; k >= 0; k--) {
    out.push({ id: makeId(), seq: seq++, type: 'void', ref: list[k].id });
    if (list[k].type !== 'bowler' && list[k].type !== 'batter') break;
  }
  return out;
}

const nextSeq = match => Math.floor((match.events || []).reduce((max, e) => Math.max(max, e.seq), 0)) + 1;
const oversText = (balls, perOver = 6) => Math.floor(balls / perOver) + '.' + balls % perOver;

function summary(S) {
  const I = last(S.innings);
  if (!I) return null;
  const perOver = S.rules.ballsPerOver, target = targetOf(S, I), ballsLeft = Math.max(0, I.maxBalls - I.legal);
  const need = target === null ? null : Math.max(0, target - I.runs);
  return {
    score: I.runs + '/' + I.wickets, overs: oversText(I.legal, perOver), target, need, ballsLeft,
    crr: I.legal ? I.runs * perOver / I.legal : 0,
    rrr: need !== null && ballsLeft ? need * perOver / ballsLeft : null
  };
}

root.CV = Object.assign(root.CV || {}, {
  DEFAULT_RULES, DISMISSALS, replay, tryEvent, undoLast, nextSeq, effectiveEvents,
  availableBatters, targetOf, oversText, summary
});
})(globalThis);
