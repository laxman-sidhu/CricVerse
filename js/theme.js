/* Runs before the page is drawn: theme, fonts and icon, without delaying the page. */
(() => {
  try { document.documentElement.dataset.theme = localStorage.getItem('cricverse-theme') || 'dark'; } catch (err) { /* storage is blocked */ }
  const add = (rel, href, extra) => document.head.append(Object.assign(document.createElement('link'), { rel, href, ...extra }));
  add('icon', 'icon.svg', { type: 'image/svg+xml' });
  add('manifest', 'manifest.webmanifest');
  add('preconnect', 'https://www.gstatic.com', { crossOrigin: 'anonymous' });
  add('preconnect', 'https://fonts.gstatic.com', { crossOrigin: 'anonymous' });
  add('stylesheet', 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..850&display=swap', { crossOrigin: 'anonymous' });
})();
