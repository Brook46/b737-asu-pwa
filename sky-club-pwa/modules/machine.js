// "The space machine": the Anatomy figure of a tellurion (anatomy/tellurion.html, built by
// anatomy/build.mjs), opened full screen over the app. A lamp is the Sun, the Earth leans on a long arm,
// the Moon goes round on a small one, and a crank turns it all: one turn is one day. The figure runs its
// own clock in its iframe; it is loaded the first time the overlay opens and unloaded on close, so it
// never runs in the background.
import { sensorState } from './sensors.js?v=34';
import { say, stop as stopSpeech } from './speech.js?v=34';
import { robotSVG } from './robot.js?v=34';

const SRC = 'anatomy/tellurion.html';   // precached as is: the place goes in the hash, which never reaches the cache key
let el = null;

function build() {
  el = document.createElement('div');
  el.id = 'machineview';
  el.className = 'moonview machineview hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'The space machine');
  el.innerHTML = `
    <div class="mc-wrap">
      <div class="mv-top">
        <button id="mc-close" class="icon-btn" aria-label="Close"><i class="ic ic-caret-left"></i></button>
        <span class="mv-title">The space machine</span>
        <button id="mc-zip" class="icon-btn lesson-listen robot-listen" aria-label="Zip tells you about the machine">${robotSVG('blink')}</button>
      </div>
      <iframe id="mc-frame" title="A tellurion: the Sun, the Earth and the Moon on a machine you turn with a crank"></iframe>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('#mc-close').addEventListener('click', closeMachine);
  el.querySelector('#mc-zip').addEventListener('click', () => {
    const text = readout();
    const day = /· day$/.test(text) ? 'It is daytime at home: the dot on the Earth faces the lamp.' : 'It is night at home: the dot on the Earth faces away from the lamp.';
    const moon = (text.match(/(New Moon|crescent Moon|half Moon|gibbous Moon|Full Moon)/) || [])[1];
    say('This lamp is the Sun', day, moon ? `The Moon looks like a ${moon.replace(' Moon', '')} from the Earth` : '', 'Drag to turn the crank. One turn is one whole day');
  });
}

function readout() {
  try { return el.querySelector('#mc-frame').contentDocument?.querySelector('[data-readout]')?.textContent || ''; } catch { return ''; }
}

export function openMachine() {
  if (!el) build();
  const lat = sensorState.lat ?? 32.0853, lon = sensorState.lon ?? 34.7818;
  const frame = el.querySelector('#mc-frame');
  frame.src = `${SRC}#lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`;
  el.classList.remove('hidden');
}

export function closeMachine() {
  if (!el) return;
  el.classList.add('hidden');
  el.querySelector('#mc-frame').src = 'about:blank';
  stopSpeech();
}

/** Any element with data-open="machine" opens the space machine; Escape closes it. */
export function initMachine() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open="machine"]')) openMachine();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el && !el.classList.contains('hidden')) closeMachine(); });
}
