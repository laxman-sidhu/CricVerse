/* Dialogs and the match rules form, shared by the tournament pages. */
(function (root) {
'use strict';
const CV = root.CV, { h, toast } = CV.app;
const box = h('dialog', {});
document.body.append(box);

const closeBox = () => box.close();
function openBox(title, ...content) {
  box.replaceChildren(h('div', { class: 'row between' }, h('h2', {}, title), h('button', { type: 'button', onclick: closeBox }, 'Close')), ...content.flat().filter(Boolean));
  if (!box.open) box.showModal();
  box.scrollTop = 0;
}
const field = (label, node) => h('label', {}, label, node);
const input = (value = '', props = {}) => h('input', { ...props, value });
const check = (label, checked) => {
  const node = h('input', { type: 'checkbox', checked });
  return { node: h('label', { class: 'check' }, node, label), get value() { return node.checked; } };
};

let busy = false;
async function act(job, done) {
  if (busy) return false;
  busy = true;
  try { await job(); if (done) toast(done); return true; }
  catch (err) { toast(err.message, true); return false; }
  finally { busy = false; }
}
/* The dialog closes only if the save succeeds, so nothing typed is lost. */
const saveButton = (text, job) => h('button', {
  type: 'button', class: 'main', style: 'width:100%;margin-top:12px', onclick: async () => { if (await act(job, 'Saved')) closeBox(); }
}, text);

const EMOJI = ['🏏', '🦁', '🐯', '🦅', '🐺', '🦈', '🐉', '🔥', '⚡', '⭐', '👑', '🚀', '😎', '💪', '🎯', '🛡️'];
function emojiPicker(value) {
  const picker = { value: value || EMOJI[0], node: h('div', { class: 'emoji' }) };
  const paint = () => picker.node.replaceChildren(...EMOJI.map(e => h('button', { type: 'button', class: e === picker.value ? 'on' : '', onclick: () => { picker.value = e; paint(); } }, e)));
  paint();
  return picker;
}

const NUMBERS = [
  ['overs', 'Overs per side', 1, 50, 8], ['playersPerSide', 'Players per side (0 = any number)', 0, 30, 0],
  ['maxOversPerBowler', 'Most overs per bowler (0 = no limit)', 0, 50, 0], ['inningsPerTeam', 'Innings per team', 1, 2, 1],
  ['widePenalty', 'Runs for a wide', 0, 5, 1], ['noBallPenalty', 'Runs for a no-ball', 0, 5, 1],
  ['win', 'Points for a win', 0, 10, 2], ['tie', 'Points for a tie', 0, 10, 1],
  ['noResult', 'Points for no result', 0, 10, 1], ['loss', 'Points for a loss', 0, 10, 0],
  ['minBalls', 'Balls faced to qualify for batting rates', 0, 500, 10], ['minBowled', 'Balls bowled to qualify for bowling rates', 0, 500, 12]
];
const POINTS = ['win', 'tie', 'noResult', 'loss'];
const CHECKS = [
  ['freeHit', 'Free hit after a no-ball', true], ['lastManBats', 'Last batter can bat alone', false],
  ['oneTipOneHand', 'One tip, one hand catches are out', false], ['noLbw', 'No LBW', false],
  ['retiredHurtReturns', 'Retired hurt batters can return', true], ['consecutive', 'Same bowler can bowl overs in a row', false],
  ['superOver', 'Super Over if a league match is tied', false], ['allOutCountsFullOvers', 'All-out teams count full overs in NRR', true]
];

function rulesForm(rules = {}) {
  const now = { ...rules, ...rules.points, noLbw: (rules.bannedDismissals || []).includes('lbw'), consecutive: (rules.maxConsecutiveOvers || 1) > 1 };
  const numbers = NUMBERS.map(([key, label, min, max, start]) => ({ key, label, min, max, node: input(now[key] === null || now[key] === undefined ? start : now[key], { type: 'number', min, max }) }));
  const checks = CHECKS.map(([key, label, start]) => ({ key, box: check(label, now[key] === undefined ? start : !!now[key]) }));
  return {
    nodes: [h('div', { class: 'two' }, numbers.map(n => field(n.label, n.node))), ...checks.map(c => c.box.node)],
    read() {
      const out = { points: {} };
      for (const n of numbers) {
        const value = Number(n.node.value);
        if (n.node.value === '' || !Number.isInteger(value) || value < n.min || value > n.max) throw new Error(n.label + ': enter a whole number from ' + n.min + ' to ' + n.max);
        if (POINTS.includes(n.key)) out.points[n.key] = value; else out[n.key] = value;
      }
      const on = Object.fromEntries(checks.map(c => [c.key, c.box.value]));
      out.maxOversPerBowler = out.maxOversPerBowler || null;
      out.maxConsecutiveOvers = on.consecutive ? 99 : 1;
      out.bannedDismissals = on.noLbw ? ['lbw'] : [];
      for (const key of ['freeHit', 'lastManBats', 'oneTipOneHand', 'retiredHurtReturns', 'superOver', 'allOutCountsFullOvers']) out[key] = on[key];
      return out;
    }
  };
}

const splitNames = text => text.split(/[,\n]/).map(x => x.trim().replace(/\.$/, '').slice(0, 40)).filter(Boolean);

CV.ui = { openBox, closeBox, field, input, check, act, saveButton, emojiPicker, rulesForm, splitNames };
})(globalThis);
