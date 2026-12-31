/* Keeps demo links inside the demo and marks every demo page as sample data. */
(function (root) {
'use strict';
const { app } = root.CV, { h, toast } = app;
app.pageUrl = (page, tid, mid) => new URL('demo-' + page + '?t=' + encodeURIComponent(tid) + '&m=' + encodeURIComponent(mid), location.href).href;
app.share = async () => toast('Sharing is off in the demo', true);
document.querySelector('main').prepend(h('div', { class: 'card row between' }, h('strong', {}, 'Demo: sample data only'), h('span', { class: 'row' },
  h('a', { class: 'btn', href: 'demo.html?t=demo' }, 'Demo tournament'),
  h('button', { onclick: () => { localStorage.removeItem('cricverse-demo'); location.href = 'demo.html?t=demo'; } }, 'Reset demo'))));
})(globalThis);
