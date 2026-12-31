/* Shared page helpers, the cloud connection and offline page loading. */
(function (root) {
'use strict';
const CV = root.CV;
const $ = id => document.getElementById(id);
try { document.documentElement.dataset.theme = localStorage.getItem('cricverse-theme') || 'dark'; } catch (err) { /* storage is blocked */ }
/* Builds page elements. Text is never treated as HTML, so names cannot inject code. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter(x => x !== null && x !== undefined && x !== false));
  return node;
}

function select(options, value, onchange) {
  const node = h('select', {}, options.map(([v, text]) => h('option', { value: v }, text)));
  node.value = value;
  if (onchange) node.onchange = () => onchange(node.value);
  return node;
}

let toastTimer;
function toast(text, isError) {
  let box = $('toast');
  if (!box) { box = h('div', { id: 'toast', role: 'status' }); document.body.append(box); }
  box.textContent = text; box.className = isError ? 'error' : ''; box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, isError ? 5000 : 2000);
}

/* Lets pages open before Firebase has loaded, including with no internet. */
function lazyCloud(config) {
  const listeners = new Set();
  let real = null, starting = null;
  const tell = online => listeners.forEach(f => f(online));
  const ready = () => starting || (starting = CV.connectFirebase(config).then(cloud => {
    real = cloud; cloud.onOnline(tell); tell(cloud.online); return cloud;
  }).catch(err => { starting = null; throw err; }));
  const base = {
    ready,
    get online() { return !!real && real.online; },
    onOnline(f) { listeners.add(f); return () => listeners.delete(f); }
  };
  addEventListener('online', () => ready().catch(() => {}));
  ready().catch(() => {});
  return new Proxy(base, {
    get: (target, key) => key in target ? target[key] : key === 'then' ? undefined
      : real ? real[key] : (...args) => ready().then(cloud => cloud[key](...args))
  });
}

const cloud = lazyCloud(root.CV_CONFIG.firebase);

function waitOnline(ms) {
  if (cloud.online) return Promise.resolve(true);
  if (!navigator.onLine) return Promise.resolve(false);
  return new Promise(resolve => {
    const finish = value => { clearTimeout(timer); stop(); resolve(value); };
    const stop = cloud.onOnline(online => { if (online) finish(true); });
    const timer = setTimeout(() => finish(false), ms);
  });
}

async function share(title, url) {
  try {
    if (navigator.share) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied'); }
  } catch (err) { if (err.name !== 'AbortError') prompt('Copy this link:', url); }
}
const pageUrl = (page, tid, mid) => new URL(page + '?t=' + encodeURIComponent(tid) + '&m=' + encodeURIComponent(mid), location.href).href;

function accountButton(slot, onUser = () => {}) {
  cloud.ready().then(real => real.onUser(user => {
    const signedIn = user && !user.isAnonymous;
    slot.replaceChildren(h('button', {
      class: 'small', onclick: () => (signedIn ? cloud.signOut() : cloud.signInHost()).catch(err => toast(err.message, true))
    }, signedIn ? 'Sign out' : 'Sign in with Google'));
    onUser(signedIn ? user : null);
  })).catch(() => slot.replaceChildren(h('span', { class: 'dim small' }, 'Offline')));
}

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

CV.app = { $, h, select, toast, cloud, store: CV.openStore(), waitOnline, share, pageUrl, accountButton, params: new URLSearchParams(location.search) };
})(globalThis);
