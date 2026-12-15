import { initExplore } from './modules/orbits.js?v=34';
import { initSky } from './modules/sky.js?v=34';
import { initStarfield } from './modules/starfield.js?v=34';
import { initBadges } from './modules/badges.js?v=34';
import { initLearn } from './modules/learn.js?v=34';
import { installResumeHardening } from './modules/resume.js?v=34';
import { isMuted, setMuted, stop as stopSpeech } from './modules/speech.js?v=34';
import { initRobot, hopRobot } from './modules/robot.js?v=34';
import { initSound, syncMute } from './modules/sound.js?v=34';
import { initMoonView } from './modules/moonview.js?v=34';
import { initPlanetView } from './modules/planetview.js?v=34';
import { initMachine } from './modules/machine.js?v=34';
import { initHome } from './modules/home.js?v=34';
import { initBodyIcons } from './modules/bodyicon.js?v=34';

const NAV_SCREENS = ['home', 'explore', 'sky', 'discover', 'badges'];

function switchScreen(name) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === `${name}-screen`));
  // A lesson lives under the Discover tab, so that tab stays lit while you read it.
  const tabName = name === 'lesson' ? 'discover' : name;
  for (const s of NAV_SCREENS) {
    const tab = document.getElementById(`nav-${s}`);
    tab.classList.toggle('active', tabName === s);
    tab.setAttribute('aria-pressed', String(tabName === s));
  }
  stopSpeech();
  document.body.dataset.screen = name; // lets CSS adapt per screen
  // Home is now the default screen, so #starfield's canvas sizes itself from a
  // display:none ancestor at init (0×0) and never recovers on its own — nudge
  // starfield.js's own resize (window 'resize' listener) once the target screen's
  // layout is live, same fix any newly-visible canvas benefits from.
  window.dispatchEvent(new Event('resize'));
  hopRobot(); // Zip hops whenever you change screen
}

function initMute() {
  const btn = document.getElementById('mute-btn');
  const apply = (muted) => {
    btn.innerHTML = muted ? '<i class="ic ic-speaker-slash"></i>' : '<i class="ic ic-speaker-high"></i>';
    btn.setAttribute('aria-pressed', String(muted));
  };
  apply(isMuted());
  btn.addEventListener('click', () => {
    const muted = !isMuted();
    setMuted(muted);
    apply(muted);
    syncMute();
  });
}

// iPad and iPhone report a turn before the new layout has settled, so every screen
// is told to measure again a moment later.
function watchRotation() {
  const again = () => [80, 360].forEach((ms) => setTimeout(() => window.dispatchEvent(new Event('resize')), ms));
  window.matchMedia('(orientation: landscape)').addEventListener?.('change', again);
  window.addEventListener('orientationchange', again);
}

function init() {
  watchRotation();
  initRobot();
  initSound();
  initExplore();
  initSky();
  initBadges();
  initStarfield(document.getElementById('starfield'));
  initStarfield(document.getElementById('home-starfield'));
  initMute();
  document.getElementById('nav-home').addEventListener('click', () => switchScreen('home'));
  document.getElementById('nav-explore').addEventListener('click', () => switchScreen('explore'));
  document.getElementById('nav-sky').addEventListener('click', () => switchScreen('sky'));
  document.getElementById('nav-discover').addEventListener('click', () => switchScreen('discover'));
  document.getElementById('nav-badges').addEventListener('click', () => switchScreen('badges'));
  initLearn({ go: switchScreen });
  initMoonView();
  initMachine();
  initPlanetView();
  initBodyIcons();
  document.body.dataset.screen = 'home';
  initHome();
  document.getElementById('home-blastoff').addEventListener('click', () => switchScreen('explore'));
  document.getElementById('home-lookoutside').addEventListener('click', () => switchScreen('sky'));
  installResumeHardening();

  // Deliberately skipped on localhost: cache-first SW + a no-cache dev server means
  // every edit would keep serving stale modules/CSS (see airline-radar-pwa/CLAUDE.md).
  if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
