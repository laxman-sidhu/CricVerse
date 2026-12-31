/* Player self-registration. The host must approve before a player joins a team. */
(function (root) {
'use strict';
const CV = root.CV, { $, h, select, toast, cloud, params } = CV.app, { field, input, act, emojiPicker } = CV.ui;
const code = (params.get('c') || '').trim().toUpperCase();
const show = (...nodes) => $('content').replaceChildren(...nodes.flat().filter(Boolean));

/* Shrinks a photo to a small square, so it stays within the free database limits. */
async function shrink(file) {
  if (!file.type.startsWith('image/') || file.size > 15e6) throw new Error('Choose an image smaller than 15 MB');
  const image = await createImageBitmap(file).catch(() => { throw new Error('This photo type is not supported'); });
  const side = Math.min(image.width, image.height), canvas = h('canvas', { width: 96, height: 96 });
  canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 96, 96);
  const data = canvas.toDataURL('image/jpeg', 0.7);
  if (data.length > 40000) throw new Error('This photo is too large');
  return data;
}

function askCode(message) {
  const box = input(code, { maxLength: 6 });
  show(h('section', { class: 'card' }, h('h1', {}, 'Join a tournament'), message && h('p', { class: 'bad' }, message), field('Joining code', box),
    h('button', { class: 'main', onclick: () => { location.href = 'join.html?c=' + encodeURIComponent(box.value.trim().toUpperCase()); } }, 'Continue')));
}

function form(invite, rejected) {
  const name = input('', { maxLength: 40, autocomplete: 'name' }), picker = emojiPicker(), file = h('input', { type: 'file', accept: 'image/*' });
  const teams = Object.entries(invite.teams || {}), chosen = params.get('team');
  const team = select([['', 'Let the host decide'], ...teams], teams.some(([id]) => id === chosen) ? chosen : '');
  show(h('section', { class: 'card' }, h('h1', {}, 'Join ' + invite.name), rejected && h('p', { class: 'bad' }, 'Your last request was not accepted. You can check your details and send another.'),
    field('Your name', name), field('Team', team), h('p', { class: 'small dim' }, 'Choose your avatar'), picker.node, field('Photo (optional)', file),
    h('p', { class: 'small dim' }, 'If the tournament is public, anyone with its link can see your name and photo.'),
    h('button', { class: 'main', style: 'width:100%', onclick: () => act(async () => {
      if (!name.value.trim()) throw new Error('Enter your name');
      const photo = file.files[0] ? await shrink(file.files[0]) : '';
      await cloud.requestToJoin(invite.tid, code, { name: name.value, teamId: team.value, emoji: picker.value, photo });
      follow(invite);
    }) }, 'Send request')));
}

let stop = null;
function follow(invite) {
  if (stop) stop();
  stop = cloud.watch('joinRequests/' + invite.tid + '/' + cloud.user().uid, r => {
    if (!r || r.status === 'rejected') return form(invite, !!r);
    const approved = r.status === 'approved';
    show(h('section', { class: 'card' }, h('h1', {}, approved ? 'You are in, ' + r.name + '!' : 'Request sent'),
      h('p', {}, approved ? 'The host approved you for ' + invite.name + '.' : 'Waiting for the host to approve you. This page updates by itself.'),
      h('a', { class: 'btn main', href: 'tournament.html?t=' + encodeURIComponent(invite.tid) }, 'View tournament')));
  }, err => toast(err.message, true));
}

(async () => {
  if (!code) return askCode();
  await cloud.ready();
  const invite = await cloud.findByCode(code);
  if (!invite) return askCode('That code was not found. Check it with the host.');
  if (cloud.user()) follow(invite); else form(invite, false);
})().catch(() => askCode('Could not connect. Check your internet and try again.'));
})(globalThis);
