// Boot: decide between live 3D and the media fallback BEFORE three.js or any GLB is requested.
const mq = (q) => matchMedia(q).matches;
function hasWebGL2() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}
function showFallback(why) {
  document.body.classList.add('fb');
  for (const id of ['stage', 'title', 'loading', 'topbar', 'dock', 'lcol', 'rcol', 'alert', 'timeline', 'thr', 'scenarios', 'hovertag', 'help', 'fig', 'notice', 'srcnote']) document.getElementById(id)?.remove();
  const fb = document.getElementById('fallback');
  fb.hidden = false;
  const v = document.getElementById('fb-video');
  v.src = 'media/turntable.mp4';
  if (!mq('(prefers-reduced-motion: reduce)')) v.autoplay = true;
  document.getElementById('fb-beauty').src = 'media/final_beauty.jpg';
  document.getElementById('fb-cut').src = 'media/final_cut.jpg';
  const note = document.getElementById('fb-why');
  if (note) note.textContent = why === 'phone' ? 'On a phone the page shows the film and two stills, to spare a 24 MB download.' : why === 'reduced motion' ? 'Reduce Motion is on, so the page shows the film and two stills.' : why === 'no WebGL2' ? 'This browser has no WebGL 2, so the live engine cannot run here.' : 'The live engine could not start here.';
  document.getElementById('fb-3d').hidden = why === 'no WebGL2';
  console.info('fallback:', why);
}
const q = new URLSearchParams(location.search);
let want3d = location.hash === '#live-3d' || q.get('fallback') === '0';
try { want3d = want3d || sessionStorage.getItem('leap3d') === '1'; } catch {}
// Only phones get the film by default (a small touch screen); tablets and computers at any window size get the live engine.
const phone = mq('(pointer: coarse)') && Math.min(screen.width, screen.height) < 600;
const why = q.get('fallback') === '1' ? 'forced'
  : !hasWebGL2() ? 'no WebGL2'
  : want3d ? null
  : phone ? 'phone'
  : mq('(prefers-reduced-motion: reduce)') ? 'reduced motion' : null;
document.getElementById('fb-3d')?.addEventListener('click', () => {
  try { sessionStorage.setItem('leap3d', '1'); } catch {}
  location.hash = 'live-3d'; location.reload();
});
if (why) showFallback(why);
else import('./engine.js?v=10').catch((e) => { console.error(e); showFallback('engine failed to start'); });

// Use 737 NG Inside's offline cache even when this page is opened straight from a link (from WhatsApp, say),
// so the model is downloaded once, not on every visit.
if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
