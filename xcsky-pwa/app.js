// app.js — Sky Monkeys orchestration, map-first.
//
// The map with the gridded weather overlay IS the main screen (SkySight-style):
// pick a layer (thermals / top / base / wind), scrub day+hour, and the whole
// viewport re-colours instantly from the cached grid. Tap anywhere → the point
// forecast (time-height chart, wind profile, detail cards) opens as a bottom
// sheet. Vanilla ES modules, no framework.

import { fetchForecast, cachedForecast, groupByDay, MODELS, reverseLabel } from './modules/meteo.js?v=23';
import { deriveHour, summariseDay } from './modules/soaring.js?v=23';
import { drawTimeHeight, drawWindProfile, drawSounding, soundingAt, drawTaskProfile, liftColor } from './modules/chart.js?v=23';
import * as U from './modules/units.js?v=23';
import * as Loc from './modules/location.js?v=23';
import * as XMap from './modules/map.js?v=23';
import * as Grid from './modules/grid.js?v=23';
import * as Takeoffs from './modules/takeoffs.js?v=23';
import * as Plan from './modules/planning.js?v=23';
import * as Recommend from './modules/recommend.js?v=23';
import * as Webcams from './modules/webcams.js?v=23';
import * as Flow from './modules/windflow.js?v=23';
import * as Store from './modules/store.js?v=23';
import * as Airspace from './modules/airspace.js?v=23';
import * as Profile from './modules/profile.js?v=23';
import * as Compare from './modules/compare.js?v=23';
import * as Week from './modules/week.js?v=23';
import { installResumeHardening } from './modules/resume.js?v=23';

// Default point if we have no saved location and GPS is unavailable:
// Ölüdeniz / Babadağ — an easy-to-recognise flying site.
const DEFAULT_LOC = { name: 'Babadağ, Turkey', lat: 36.55, lon: 29.13 };

const savedModel = localStorage.getItem('xcsky.model');
let savedColor = localStorage.getItem('xcsky.color') || localStorage.getItem('xcsky.layer');
if (!savedColor || savedColor === 'wind') savedColor = 'climb';   // 'wind' is now a toggle
const state = {
  loc: Loc.loadLast() || DEFAULT_LOC,
  // Reset any saved model that's no longer offered (e.g. ECMWF/ICON, which
  // lack boundary-layer height and so produce an all-zero forecast).
  model: MODELS.some((m) => m.id === savedModel) ? savedModel : 'best_match',
  color: savedColor,                                  // colour field: climb/top/base/off
  windOn: localStorage.getItem('xcsky.wind') === '1', // wind barbs overlay
  convOn: localStorage.getItem('xcsky.conv') === '1', // convergence overlay
  flowOn: localStorage.getItem('xcsky.flow') === '1', // animated wind flow
  windLevel: localStorage.getItem('xcsky.windLevel') || 'sfc',
  forecast: null,      // point forecast for state.loc
  days: [],
  dayIndex: 0,
  hourIndex: null,     // index into the selected day's hours
  loading: false,
  takeoffsOn: false,
  routesOn: false,
};

let tkLayer = null;      // Leaflet layer group for ranked takeoff markers
let tkSites = [];        // last-fetched launch sites for the viewport
let planLayer = null;    // the chosen day's launch + route on the map
let week = [];           // Week.planWeek() result, one entry per day
let weekView = true;     // showing the week list (vs. one day's plan)

const $ = (id) => document.getElementById(id);

// ── boot ────────────────────────────────────────────────────────────────────
function boot() {
  populateModelSelect();
  syncUnitsButton();
  renderLayerChips();
  wireEvents();
  document.body.classList.add('weekview');
  // Floating panels sit just above the dock, whatever its height.
  const dock = document.querySelector('.dock');
  const setDockH = () => document.documentElement.style.setProperty('--dock-h', `${dock.offsetHeight}px`);
  if (window.ResizeObserver) new ResizeObserver(setDockH).observe(dock);
  setDockH();
  installResumeHardening(() => { if (!state.loading) refreshAll(true); });

  const start = () => {
    renderLocName();
    XMap.initMainMap('bigmap', {
      center: state.loc,
      onPick: onMapPick,
    });
    Grid.watchMap(XMap.getMap(), () => state.model, () => { renderOverlay(); if (weekView) scheduleWeek(); });
    Plan.initPlanner(XMap.getMap(), {
      onChange: (st) => { renderPlanStats(st); scheduleProfile(); },
    });
    initAirspaceLayer();
    let tkT = null;
    XMap.getMap().on('moveend', () => {
      if (anyWindLayer()) renderAltBar();
      if (weekView) scheduleWeek();          // new area → new answer (day view stays put)
      if (state.routesOn) refreshRoutes();
      if (!state.takeoffsOn) return;
      clearTimeout(tkT);
      tkT = setTimeout(refreshTakeoffs, 600);
    });
    refreshAll();
  };

  // Leaflet loads deferred; wait for it before building the map.
  const waitL = () => (window.L ? afterGps(start) : setTimeout(waitL, 50));
  waitL();
}

/** Try GPS once when there's no saved location, then continue. */
function afterGps(next) {
  if (Loc.loadLast()) { next(); return; }
  Loc.geolocate()
    .then((loc) => { state.loc = loc; Loc.saveLast(loc); })
    .catch(() => { /* keep default */ })
    .finally(next);
}

function populateModelSelect() {
  const sel = $('model-select');
  sel.innerHTML = MODELS.map((m) => `<option value="${m.id}" title="${m.label}">${m.short || m.label}</option>`).join('');
  sel.value = state.model;
}

// ── data ─────────────────────────────────────────────────────────────────────
/** Refresh both the point forecast and the map grid. */
async function refreshAll(quiet = false) {
  if (state.loading) return;
  state.loading = true;
  const hadForecast = !!state.forecast;
  if (!quiet && !hadForecast) setStatus('Loading forecast…', 'loading');
  try {
    const [fc] = await Promise.all([
      fetchForecast({ lat: state.loc.lat, lon: state.loc.lon, model: state.model, days: 7 }),
      Grid.ensureGrid(XMap.getMap(), state.model),
    ]);
    state.forecast = fc;
    state.days = groupByDay(fc);
    if (state.dayIndex >= state.days.length) state.dayIndex = 0;
    pickDefaultHour();
    state.dataAt = Date.now();
    state.dataStale = false;
    clearStatus();
    renderAll();
    renderConnBadge();
    scheduleWeek();
  } catch (err) {
    console.error(err);
    const limited = /\b429\b/.test(err.message || '');
    // No live data — fall back to whatever we cached for this point.
    if (!hadForecast) {
      const cached = await cachedForecast({ lat: state.loc.lat, lon: state.loc.lon, model: state.model })
        .catch(() => null);
      if (cached && cached.forecast) {
        state.forecast = cached.forecast;
        state.days = groupByDay(cached.forecast);
        if (state.dayIndex >= state.days.length) state.dayIndex = 0;
        pickDefaultHour();
        state.dataAt = cached.at;
        state.dataStale = true;
        clearStatus();
        renderAll();
        renderConnBadge();
        scheduleWeek();
        state.loading = false;
        return;
      }
    }
    if (hadForecast) {
      // A refresh failed but we already have a good forecast — keep showing it
      // rather than blanking the app, and say so briefly.
      setStatus(limited ? 'Busy upstream — still showing the last forecast'
                        : 'Couldn\'t refresh — still showing the last forecast', 'loading');
      setTimeout(clearStatus, 3000);
    } else {
      setStatus(limited
        ? 'Weather service is busy (rate limit). Tap to try again.'
        : `Couldn't load forecast: ${err.message}. Tap to retry.`, 'error', () => refreshAll());
    }
  } finally {
    state.loading = false;
  }
}

// Coalesce rapid refetches (location + model changed together, etc.) so we
// don't fire two heavy requests back-to-back and trip the limit ourselves.
let refreshT = null;
function scheduleRefresh() {
  clearTimeout(refreshT);
  refreshT = setTimeout(() => refreshAll(), 220);
}

/** Default the hour scrubber to the best hour of the selected day. */
function pickDefaultHour() {
  const day = state.days[state.dayIndex];
  if (!day) { state.hourIndex = null; return; }
  const now = new Date();
  const isToday = day.dayKey === now.toISOString().slice(0, 10);
  const { bestHour } = summariseDay(day.hours, state.forecast.elevation);
  let idx = bestHour ? day.hours.findIndex((h) => h.iso === bestHour.iso) : -1;
  if (isToday) {
    const cur = day.hours.findIndex((h) => h.hourOfDay >= now.getHours());
    if (cur >= 0 && idx < cur) idx = cur;
  }
  state.hourIndex = idx >= 0 ? idx : Math.min(13, day.hours.length - 1);
}

function currentDay() { return state.days[state.dayIndex]; }
function currentHourOfDay() {
  const day = currentDay();
  if (!day || state.hourIndex == null) return 13;
  return day.hours[state.hourIndex]?.hourOfDay ?? 13;
}

// ── render ───────────────────────────────────────────────────────────────────
function renderAll() {
  renderOverlay();
  renderLegend();
  syncSlider();
  renderSheet();
}

function renderOverlay() {
  const day = currentDay();
  if (!day) return;
  Grid.render(XMap.getMap(),
    { color: state.color, wind: state.windOn, convergence: state.convOn, windLevel: state.windLevel },
    day.dayKey, currentHourOfDay());
  updateFlow();
  renderAltBar();
  if (state.takeoffsOn) renderTakeoffs();   // re-rank for the new day
  if (state.routesOn) refreshRoutes();      // keyed by day+area → cheap on hour scrubs
  if (Plan.isActive() && !$('task-body').classList.contains('hidden')) drawProfileCanvas(Profile.taskStats(Plan.waypoints()));
  updateHourReadout();
}

// ── animated wind flow + altitude bar ────────────────────────────────────────
function anyWindLayer() { return state.windOn || state.convOn || state.flowOn; }

function updateFlow() {
  const day = currentDay();
  if (state.flowOn && day) {
    if (!Flow.isOn()) Flow.start(XMap.getMap());
    Flow.setField(Grid.windField(day.dayKey, currentHourOfDay(), state.windLevel));
  } else if (Flow.isOn()) {
    Flow.stop();
  }
}

function renderAltBar() {
  const el = $('alt-bar');
  const day = currentDay();
  if (!anyWindLayer() || !day) { el.classList.add('hidden'); return; }
  const c = XMap.getMap().getCenter();
  const profile = Grid.levelProfile(c.lat, c.lng, day.dayKey, currentHourOfDay());
  if (!profile.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  // Highest level at the top.
  el.innerHTML = '<div class="alt-title">Wind at</div>' + profile.slice().reverse().map((lv) => {
    const active = lv.id === state.windLevel ? ' active' : '';
    const barb = lv.spd != null ? Grid.barbSvg(lv.spd, lv.dir) : '';
    return `<button class="alt-level${active}" data-lv="${lv.id}">
      <span class="alt-barb">${barb}</span>
      <span class="alt-level-txt"><span class="alt-level-h">${lv.label}</span>
        <span class="alt-level-w">${lv.spd != null ? U.wind(lv.spd) : '—'} ${U.compass(lv.dir)}</span></span>
    </button>`;
  }).join('');
  el.querySelectorAll('.alt-level').forEach((b) => {
    b.onclick = () => {
      state.windLevel = b.dataset.lv;
      localStorage.setItem('xcsky.windLevel', state.windLevel);
      renderOverlay();
    };
  });
}

// ── ranked takeoffs (ParaglidingEarth) ───────────────────────────────────────
function tkGroup() {
  if (!tkLayer) tkLayer = L.layerGroup().addTo(XMap.getMap());
  return tkLayer;
}

async function refreshTakeoffs() {
  if (!state.takeoffsOn) return;
  state.tkNote = 'Loading takeoffs…'; renderMapNote();
  tkSites = await Takeoffs.fetchTakeoffs(XMap.getMap().getBounds());
  renderTakeoffs();
}

function renderTakeoffs() {
  const day = currentDay();
  const layer = tkGroup();
  layer.clearLayers();
  if (!day || !tkSites.length) {
    state.tkNote = tkSites.length ? '' : 'No takeoffs in view';
    renderMapNote();
    return;
  }
  // Rank for the SELECTED DAY: each launch keeps its best hour of that day.
  const ranked = Takeoffs.rankSitesForDay(tkSites, day.dayKey);
  ranked.forEach((r, i) => {
    const rank = i + 1;
    const top = rank <= 5;
    const color = Takeoffs.scoreColor(r.score);
    const html = top
      ? `<div class="tk-pin tk-rank" style="--c:${color}">${rank}</div>`
      : `<div class="tk-pin" style="--c:${color}"></div>`;
    const icon = L.divIcon({ className: 'tk-icon', html, iconSize: [22, 22], iconAnchor: [11, 11] });
    const m = L.marker([r.site.lat, r.site.lon], { icon, zIndexOffset: r.score });
    m.bindTooltip(`#${rank} ${r.site.name}`, { direction: 'top', offset: [0, -9], opacity: 0.85 });
    const w = r.wx;
    m.bindPopup(
      `<b>#${rank} · ${r.site.name}</b><br>` +
      `Score ${r.score} — ${r.reason} · peaks ${String(r.bestHour).padStart(2, '0')}:00<br>` +
      `${U.alt(r.site.alt)} · wind ${U.compass(w.windDir)} ${U.wind(w.wind)} · climb ${U.climb(w.climb)}<br>` +
      `<a href="${r.site.link}" target="_blank" rel="noopener">ParaglidingEarth ↗</a>`
    );
    layer.addLayer(m);
  });
  const best = ranked[0];
  state.tkNote = best ? `Best takeoff: ${best.site.name}` : `${tkSites.length} takeoffs`;
  renderMapNote();
}

function toggleTakeoffs() {
  state.takeoffsOn = !state.takeoffsOn;
  $('tk-btn').setAttribute('aria-pressed', String(state.takeoffsOn));
  if (state.takeoffsOn) {
    refreshTakeoffs();
  } else {
    if (tkLayer) tkLayer.clearLayers();
    state.tkNote = ''; renderMapNote();
  }
}

// ── best routes of the day (top-3 launches → balanced XC lines) ─────────────
let routesLayer = null, routesKey = '';

async function refreshRoutes(force = false) {
  if (!state.routesOn) return;
  const day = currentDay();
  if (!day || !Grid.gridReady()) return;
  const b = XMap.getMap().getBounds();
  const key = `${day.dayKey}|${b.getSouth().toFixed(1)},${b.getWest().toFixed(1)},${b.getNorth().toFixed(1)},${b.getEast().toFixed(1)}`;
  if (!force && key === routesKey) return;      // same day + same area → keep
  routesKey = key;

  const sites = await Takeoffs.fetchTakeoffs(b);
  const ranked = Takeoffs.rankSitesForDay(sites, day.dayKey);
  if (!routesLayer) routesLayer = L.layerGroup().addTo(XMap.getMap());
  routesLayer.clearLayers();
  const colors = ['#f2c14e', '#5ec2ff', '#7ce0a8'];
  ranked.slice(0, 3).forEach((r, i) => {
    const start = { lat: r.site.lat, lon: r.site.lon };
    const soar = [];
    for (let h = 9; h <= 18; h++) {
      const wx = Grid.sampleAt(start.lat, start.lon, day.dayKey, h);
      if (wx && wx.climb >= 0.5) soar.push(h);
    }
    const rt = Recommend.recommendRoute(start, day.dayKey, soar);
    if (!rt || rt.km < 10) return;
    const xc = Math.round(Recommend.xcScore5(rt.path) / 10) * 10;
    L.polyline(rt.path.map((p) => [p.lat, p.lon]),
      { color: colors[i], weight: 3, opacity: 0.9, dashArray: i ? '6 5' : null }).addTo(routesLayer);
    L.marker([start.lat, start.lon], {
      icon: L.divIcon({ className: '', html: `<div class="route-badge" style="--c:${colors[i]}">${i + 1}</div>`, iconSize: [20, 20], iconAnchor: [10, 10] }),
      zIndexOffset: 500,
    }).bindTooltip(`#${i + 1} ${r.site.name} · ~${xc} km (5-pt)`, { direction: 'top', offset: [0, -8] }).addTo(routesLayer);
  });
}

function toggleRoutes() {
  state.routesOn = !state.routesOn;
  $('routes-toggle').setAttribute('aria-pressed', String(state.routesOn));
  if (state.routesOn) { routesKey = ''; refreshRoutes(true); }
  else if (routesLayer) routesLayer.clearLayers();
}

// XC ground-speed colour: how fast you can fly a leg (km made good per hour).
function speedColor(kmh) {
  if (kmh < 12) return '#5c9cc9';   // slow — weak air
  if (kmh < 18) return '#3fae74';
  if (kmh < 24) return '#9fcb3f';
  if (kmh < 28) return '#f2c14e';   // quick
  return '#ef7d3b';                  // ripping
}

// ── THE WEEK: which day is best for XC, when, and from where ─────────────────
let weekT = null, weekSeq = 0;

/** Recompute the week shortly after the map settles (grid or area changed). */
function scheduleWeek() {
  clearTimeout(weekT);
  weekT = setTimeout(computeWeek, 500);
}

async function computeWeek() {
  if (!state.days.length || !Grid.gridReady()) return;
  const seq = ++weekSeq;
  const sites = await Takeoffs.fetchTakeoffs(XMap.getMap().getBounds()).catch(() => []);
  if (seq !== weekSeq) return;                       // a newer request superseded us
  week = Week.planWeek(sites, state.days.map((d) => ({ dayKey: d.dayKey, date: d.date })));
  if (!sites.length) nameSpots(seq);
  $('week-area').textContent = sites.length
    ? `${sites.length} takeoffs in view`
    : 'in view';
  if (weekView) renderWeek();
  else if (week[state.dayIndex]) showDay(state.dayIndex, { refit: false });
}

/** Grid-cell launches have no name — label them by the nearest town. */
const placeNames = new Map();
async function nameSpots(seq) {
  const spots = week.flatMap((d) => (d.launch ? [d.launch, ...d.alternatives.map((a) => a.launch)] : []))
    .filter((l) => !l.name);
  for (const l of spots) {
    const key = `${l.lat.toFixed(2)},${l.lon.toFixed(2)}`;
    if (!placeNames.has(key)) placeNames.set(key, await reverseLabel(l.lat, l.lon).catch(() => ''));
    if (seq !== weekSeq) return;
    const n = placeNames.get(key);
    if (n) l.name = `Near ${n}`;
  }
  if (weekView) renderWeek();
}

const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const dayName = (d, i) => (i === 0 && isToday(d) ? 'Today' : U.dayLabel(d.date));

function renderWeek() {
  const el = $('week-list');
  if (!week.length) { el.innerHTML = '<div class="week-empty">Loading the week…</div>'; return; }
  const best = Week.bestDayIndex(week);
  const maxKm = Math.max(40, ...week.map((d) => d.km || 0));
  el.innerHTML = week.map((d, i) => {
    const isBest = i === best;
    const pct = Math.round(((d.km || 0) / maxKm) * 100);
    const where = !d.launch ? '<span class="wr-none">no XC</span>'
      : `<span class="wr-where">${d.launch.name || 'Best spot'}</span><span class="wr-when"> · ${hh(d.launchHour)} → ${d.heading || '—'}</span>`;
    return `<button class="week-row${isBest ? ' best' : ''}" data-i="${i}"
        style="--pct:${pct}%;--fly:${xcColor(d.score)}">
      <span class="wr-day">${dayName(d, i)}${isBest ? ' <i class="wr-badge">★</i>' : ''}</span>
      <span class="wr-mid">${where}</span>
      <span class="wr-km">${d.km ? `${d.km}<small> km</small>` : '—'}</span>
    </button>`;
  }).join('');
  el.querySelectorAll('.week-row').forEach((b) => { b.onclick = () => showDay(+b.dataset.i); });
}

function xcColor(score) {
  if (score >= 60) return '#ef7d3b';
  if (score >= 40) return '#f2c14e';
  if (score >= 20) return '#7cc143';
  return '#5c6b80';
}

/** One day's plan: launch, time, direction, distance — drawn on the map. */
function showDay(i, { refit = true } = {}) {
  const d = week[i];
  if (!d) return;
  weekView = false;
  document.body.classList.remove('weekview');
  state.dayIndex = i;
  const day = currentDay();
  if (d.launchHour != null && day) {
    const idx = day.hours.findIndex((h) => h.hourOfDay >= d.launchHour + 1);  // mid-flight view
    if (idx >= 0) state.hourIndex = idx;
  } else pickDefaultHour();

  $('week').classList.add('hidden');
  $('day-card').classList.remove('hidden');
  $('dc-title').textContent = `${dayName(d, i)}${i === Week.bestDayIndex(week) ? ' — best day' : ''}`;
  $('dc-score').textContent = d.label;
  $('dc-score').style.setProperty('--fly', xcColor(d.score));

  if (!d.launch) {
    $('dc-plan').innerHTML = 'No cross-country today in this area.';
    $('dc-why').textContent = 'Thermals too weak, or the wind doesn’t suit the takeoffs. Try another day or move the map.';
    $('dc-alts').innerHTML = '';
  } else {
    const name = d.launch.name || 'the marked spot';
    const at = /^Near /.test(name) ? `near <b>${name.slice(5)}</b>` : `at <b>${name}</b>`;
    $('dc-plan').innerHTML =
      `Launch ${at} at <b>${hh(d.launchHour)}</b>, fly <b>${d.heading}</b>` +
      (d.km ? ` — about <b>${d.km} km</b>` : '');
    $('dc-why').textContent =
      `Thermals ${d.peakClimb < 1 ? 'weak, ' : ''}up to ${U.climb(d.peakClimb)}, to ${U.alt(d.top)}. ` +
      `Flyable ${hh(d.window[0])}–${hh(d.window[1])}` +
      (d.wind ? ` · wind ${U.compass(d.windDir)} ${U.wind(d.wind)}.` : '.');
    $('dc-alts').innerHTML = d.alternatives.length
      ? '<span class="dc-alts-k">Or from:</span>' + d.alternatives.map((a, k) =>
        `<button class="chip-btn alt" data-k="${k}">${a.launch.name || 'Spot ' + (k + 2)} · ${a.km} km</button>`).join('')
      : '';
    $('dc-alts').querySelectorAll('.alt').forEach((b) => {
      b.onclick = () => {
        // Promote the alternative to the main plan for this day.
        const k = +b.dataset.k;
        const cur = { ...d }; const alt = d.alternatives[k];
        week[i] = { ...d, ...alt, alternatives: [cur, ...d.alternatives.filter((_, j) => j !== k)].map(stripAlts) };
        showDay(i);
      };
    });
  }
  drawDayPlan(d, refit);
  syncSlider();
  if (day) paintSliderWindow(day, d.launch ? d.window : null);
  renderOverlay();
}
const stripAlts = (e) => ({ launch: e.launch, window: e.window, launchHour: e.launchHour, route: e.route,
  km: e.km, heading: e.heading, peakClimb: e.peakClimb, top: e.top, wind: e.wind, windDir: e.windDir });

function drawDayPlan(d, refit) {
  const map = XMap.getMap();
  if (!planLayer) planLayer = L.layerGroup().addTo(map);
  planLayer.clearLayers();
  if (!d.launch) return;
  const pts = [[d.launch.lat, d.launch.lon]];
  if (d.route && d.route.path.length > 1) {
    const path = d.route.path;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1], b = path[k];
      L.polyline([[a.lat, a.lon], [b.lat, b.lon]],
        { color: speedColor(haversineKm(a, b)), weight: 6, opacity: 0.95, lineCap: 'round' }).addTo(planLayer);
      pts.push([b.lat, b.lon]);
      // Hour markers along the route — "where you'll be when".
      if (d.route.times[k] != null && k < path.length - 1) {
        L.marker([b.lat, b.lon], { icon: L.divIcon({ className: '', html: `<div class="route-time">${hh(d.route.times[k])}</div>`, iconSize: [40, 16], iconAnchor: [20, -6] }), interactive: false }).addTo(planLayer);
      }
    }
    const end = path[path.length - 1];
    L.circleMarker([end.lat, end.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#f2c14e', fillOpacity: 1 }).addTo(planLayer);
  }
  d.alternatives.forEach((a, k) => {
    L.marker([a.launch.lat, a.launch.lon], {
      icon: L.divIcon({ className: '', html: `<div class="route-badge">${k + 2}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
    }).bindTooltip(`${a.launch.name || 'Spot'} · ${a.km} km`, { direction: 'top', offset: [0, -9] }).addTo(planLayer);
  });
  L.marker([d.launch.lat, d.launch.lon], {
    icon: L.divIcon({ className: '', html: '<div class="rec-start">★</div>', iconSize: [28, 28], iconAnchor: [14, 14] }),
    zIndexOffset: 1000,
  }).bindTooltip(d.launch.name || 'Launch here', { direction: 'top', offset: [0, -12], permanent: !!d.launch.name })
    .addTo(planLayer);
  if (refit) {
    // Keep the plan clear of the top bar and the card at the bottom.
    const dockH = document.querySelector('.dock').offsetHeight;
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [40, 140], paddingBottomRight: [40, dockH + 20], maxZoom: 11 });
  }
}

function showWeek() {
  weekView = true;
  document.body.classList.add('weekview');
  if (planLayer) planLayer.clearLayers();
  $('day-card').classList.add('hidden');
  $('week').classList.remove('hidden');
  renderWeek();
  scheduleWeek();                         // the map may have moved while viewing a day
}

/** Shade the flyable hours on the time slider so "when" is visible at a glance. */
function paintSliderWindow(day, win) {
  const slider = $('hour-slider');
  const n = day.hours.length - 1;
  if (!win || n <= 0) { slider.style.removeProperty('--win'); return; }
  const i0 = day.hours.findIndex((h) => h.hourOfDay >= win[0]);
  const i1 = day.hours.findIndex((h) => h.hourOfDay >= win[1]);
  const a = (Math.max(0, i0) / n) * 100, b = ((i1 < 0 ? n : i1) / n) * 100;
  slider.style.setProperty('--win',
    `linear-gradient(90deg, transparent ${a}%, var(--soar) ${a}%, var(--soar) ${b}%, transparent ${b}%)`);
}

const haversineKm = (a, b) => {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// ── task planner ──────────────────────────────────────────────────────────────
function renderPlanStats(st) {
  if (!st || st.n === 0) { $('plan-stats').textContent = 'Tap the map to add turnpoints'; return; }
  let s = `${st.n} TP · ${st.total.toFixed(1)} km`;
  if (st.n >= 3) s += ` · triangle ${st.closed.toFixed(1)} km`;
  $('plan-stats').textContent = s;
}

function togglePlan() {
  const on = !Plan.isActive();
  Plan.setActive(on);
  $('plan-btn').setAttribute('aria-pressed', String(on));
  $('plan-bar').classList.toggle('hidden', !on);
  document.body.classList.toggle('planning', on);
  if (on) showWeek();
  Airspace.setInteractive(!on, asLayer);   // let taps through to the map while planning
  if (on) { renderPlanStats(Plan.stats()); scheduleProfile(); }
  else $('task-panel').classList.add('hidden');
}

// ── local airspace (OpenAir / GeoJSON, imported on-device) ──────────────────
let asLayer = null;

async function initAirspaceLayer() {
  asLayer = L.layerGroup().addTo(XMap.getMap());
  try {
    const { zones, meta } = await Airspace.load();
    if (zones.length) { Airspace.render(asLayer); renderAsStatus(meta); }
  } catch { /* no local airspace stored — that's the normal case */ }
}

function renderAsStatus(meta) {
  const n = Airspace.count();
  const el = $('as-status');
  if (!el) return;
  el.textContent = n
    ? `${n} areas from ${meta && meta.name ? meta.name : 'your file'}`
    : 'No airspace file';
  $('as-clear').hidden = !n;
}

async function importAirspaceFile(file) {
  if (!file) return;
  setStatus(`Reading ${file.name}…`, 'loading');
  try {
    const text = await file.text();
    const zones = Airspace.parseAirspace(text, file.name);
    if (!zones.length) throw new Error('No airspace found in that file');
    await Airspace.save(zones, { name: file.name });
    Airspace.render(asLayer);
    Profile.invalidate();
    renderAsStatus({ name: file.name });
    scheduleProfile();
    setStatus(`${zones.length} airspace zones loaded`, 'loading');
    setTimeout(clearStatus, 2400);
  } catch (err) {
    setStatus(`Airspace import failed: ${err.message}`, 'error');
    setTimeout(clearStatus, 3200);
  }
}

function wireAirspaceImport() {
  const drop = $('as-drop');
  if (!drop) return;
  $('as-pick').onclick = () => $('as-file').click();
  $('as-file').onchange = (e) => { importAirspaceFile(e.target.files[0]); e.target.value = ''; };
  $('as-clear').onclick = async () => {
    await Airspace.clear();
    if (asLayer) asLayer.clearLayers();
    Profile.invalidate();
    renderAsStatus(null); scheduleProfile();
  };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault(); drop.classList.add('over');
  }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault(); drop.classList.remove('over');
  }));
  drop.addEventListener('drop', (e) => importAirspaceFile(e.dataTransfer.files[0]));
  renderAsStatus(null);
}

// ── task cross-section (terrain + airspace + wind along the legs) ────────────
let profileT = null, profileSamples = null;

/** Debounced rebuild — dragging a turnpoint fires change events continuously. */
function scheduleProfile() {
  clearTimeout(profileT);
  profileT = setTimeout(refreshProfile, 260);
}

async function refreshProfile() {
  const panel = $('task-panel');
  const wpts = Plan.waypoints();
  if (!Plan.isActive() || wpts.length < 2) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');

  const stats = Profile.taskStats(wpts);
  $('task-summary').textContent =
    `Task profile · ${stats.total.toFixed(1)} km` +
    (stats.fai ? (stats.fai.valid ? ' · FAI ✓' : ' · FAI ✗') : '');

  // Leg chips.
  $('task-legs').innerHTML =
    stats.legs.map((d, i) => `<span>L${i + 1} ${d.toFixed(1)} km</span>`).join('') +
    (stats.closing ? `<span>close ${stats.closing.toFixed(1)} km</span>` : '') +
    `<span class="total">total ${(stats.closing ? stats.perimeter : stats.total).toFixed(1)} km</span>`;

  const fai = $('task-fai');
  if (!stats.fai) {
    fai.className = 'task-fai';
    fai.textContent = wpts.length < 4
      ? 'Drop 3 turnpoints for an FAI triangle check.'
      : 'FAI triangle check applies to exactly 3 turnpoints.';
  } else {
    const pct = (stats.fai.minPct * 100).toFixed(1);
    fai.className = 'task-fai ' + (stats.fai.valid ? 'ok' : 'no');
    fai.textContent = stats.fai.valid
      ? `FAI triangle valid — shortest side ${pct}% of perimeter (needs ≥28%).`
      : `Not an FAI triangle — shortest side ${pct}% of perimeter (needs ≥28%).`;
  }

  if ($('task-body').classList.contains('hidden')) return;   // collapsed: skip the fetch

  try {
    profileSamples = await Profile.buildProfile(wpts);
  } catch { profileSamples = null; }
  drawProfileCanvas(stats);
}

function drawProfileCanvas(stats) {
  if (!profileSamples) return;
  const wpts = Plan.waypoints();
  const day = currentDay();
  const hour = currentHourOfDay();

  // Wind at the mid-point of each leg, and the working top, from the grid.
  const winds = [];
  let top = 0;
  for (let i = 1; i < wpts.length; i++) {
    const mid = { lat: (wpts[i - 1].lat + wpts[i].lat) / 2, lon: (wpts[i - 1].lon + wpts[i].lon) / 2 };
    const wx = day && hour != null ? Grid.sampleAt(mid.lat, mid.lon, day.dayKey, hour) : null;
    winds.push(wx ? { spd: wx.wind, dir: wx.windDir } : null);
    if (wx && wx.top) top = Math.max(top, wx.top);
  }
  drawTaskProfile($('task-xsec'), profileSamples, { wpts, winds, top, height: 190 });
}

function renderLocName() { $('loc-name').textContent = state.loc.name; }

// ── connection / data freshness ──────────────────────────────────────────────
function renderConnBadge() {
  const el = $('conn-badge');
  const offline = !navigator.onLine;
  const at = state.dataAt ? Store.timeLabel(state.dataAt) : '';
  if (offline) {
    el.hidden = false; el.className = 'conn-badge offline';
    el.textContent = at ? `Offline — cached at ${at}` : 'Offline — no cached data';
  } else if (state.dataStale) {
    el.hidden = false; el.className = 'conn-badge stale';
    el.textContent = at ? `Cached at ${at} — tap to refresh` : 'Cached data — tap to refresh';
    el.onclick = () => refreshAll();
  } else if (at) {
    // All well: say so briefly, then get out of the way.
    el.hidden = false; el.className = 'conn-badge ok';
    el.textContent = `Updated ${at}`;
    clearTimeout(renderConnBadge.t);
    renderConnBadge.t = setTimeout(() => { if (el.className === 'conn-badge ok') el.hidden = true; }, 4000);
  } else {
    el.hidden = true;
  }
}

// ── high-contrast sunlight theme ─────────────────────────────────────────────
function applyTheme(sun) {
  document.documentElement.setAttribute('data-theme', sun ? 'sun' : 'night');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', sun ? '#ffffff' : '#0a0f1a');
  $('sun-btn').setAttribute('aria-pressed', String(sun));
  Grid.setHighContrast(sun);      // punchier overlay alpha for direct sun
  if (state.forecast) { renderOverlay(); renderSheet(); }
}

function renderLayerChips() {
  const el = $('layer-chips');
  el.innerHTML = Grid.COLOR_LAYERS.map((l) => `
    <button class="radio-row${l.id === state.color ? ' active' : ''}" role="radio"
      aria-checked="${l.id === state.color}" data-id="${l.id}">
      <i class="radio"></i>
      <span class="sw-text"><b>${l.label}</b><small>${l.desc || ''}</small></span>
    </button>`).join('');
  el.querySelectorAll('.radio-row').forEach((b) => {
    b.onclick = () => {
      state.color = b.dataset.id;
      localStorage.setItem('xcsky.color', state.color);
      renderLayerChips();
      renderLegend();
      renderOverlay();
    };
  });
  const cur = Grid.COLOR_LAYERS.find((l) => l.id === state.color);
  $('layers-name').textContent = cur ? cur.label : 'Plain map';
}

function renderLegend() {
  const spec = Grid.legend(state.color);
  const el = $('legend');
  let html = '';
  if (spec) {
    html = `<span class="legend-title">${spec.title}</span>` +
      spec.items.map((it) => `<span class="legend-item"><i style="background:${it.color}"></i>${it.label}</span>`).join('');
  }
  if (state.convOn) {
    html += `<span class="legend-item"><i style="background:#7cf0ff"></i>convergence</span>`;
  }
  el.innerHTML = html;
}

// ── point-forecast sheet ─────────────────────────────────────────────────────
function renderSheet() {
  if ($('fc-sheet').classList.contains('hidden')) return;
  $('fc-title').textContent = state.loc.name;
  renderSummary();
  renderCharts();
  renderChartLegend();
  renderDetail();
  renderSounding();
}

// ── model comparison ─────────────────────────────────────────────────────────
// Loaded on demand: it's a second network request, and on a rate-limited
// connection you don't want it firing every time the sheet opens.
async function loadComparison() {
  const day = currentDay();
  if (!day) return;
  const btn = $('cmp-load');
  btn.disabled = true; btn.textContent = 'Comparing…';
  try {
    const rows = await Compare.compareDay({
      lat: state.loc.lat, lon: state.loc.lon,
      dayKey: day.dayKey, elevation: state.forecast.elevation,
    });
    renderComparison(rows);
    btn.textContent = 'Refresh';
  } catch (err) {
    $('cmp-table').innerHTML = `<div class="cmp-empty">Couldn't compare models: ${err.message}</div>`;
    btn.textContent = 'Retry';
  } finally {
    btn.disabled = false;
  }
}

function renderComparison(rows) {
  const el = $('cmp-table');
  if (!rows.length) { el.innerHTML = '<div class="cmp-empty">No other models cover this point.</div>'; return; }
  const sp = Compare.spread(rows);
  const head = '<div class="cmp-row cmp-head"><span>Model</span><span>Climb</span><span>Top</span><span>Base</span><span>Peak</span></div>';
  const body = rows.map((r) => `
    <div class="cmp-row">
      <span class="cmp-model">${r.label}</span>
      <span style="color:${liftColor(r.peakClimb)}">${r.peakClimb.toFixed(1)}</span>
      <span>${r.peakTop != null ? U.alt(r.peakTop) : '—'}</span>
      <span>${r.base != null ? U.alt(r.base) : 'blue'}</span>
      <span>${String(r.bestHour).padStart(2, '0')}:00</span>
    </div>`).join('');
  const verdict = sp
    ? (sp.topRange != null && sp.topRange > 800) || sp.climbRange > 0.9
      ? `<div class="cmp-verdict poor">Models disagree — ${sp.topRange != null ? `${Math.round(sp.topRange)} m` : ''} spread on top, ${sp.climbRange.toFixed(1)} m/s on climb. Keep the plan flexible.</div>`
      : `<div class="cmp-verdict good">Models broadly agree — a plannable day.</div>`
    : '';
  el.innerHTML = head + body + verdict;
}

// ── sounding + thermal metrics ───────────────────────────────────────────────
let sdGeom = null;         // canvas geometry from the last draw (y ↔ altitude)
let sdCursorZ = null;      // altitude MSL of the draggable read-out line

function renderSounding() {
  const day = currentDay();
  if (!day || state.hourIndex == null || $('fc-sheet').classList.contains('hidden')) return;
  const hr = day.hours[state.hourIndex];
  if (!hr) return;
  sdGeom = drawSounding($('sounding'), hr, state.forecast.elevation,
    { height: 210, cursorZ: sdCursorZ });
  renderSdReadout(hr);
  renderThermalMetrics(hr);
}

/** Convective metrics, in both m/s and knots — the numbers pilots quote. */
function renderThermalMetrics(hr) {
  const terrain = state.forecast.elevation;
  const d = deriveHour(hr, terrain);
  const kts = (ms) => (ms * 1.94384).toFixed(1);
  const card = (label, value, sub) =>
    `<div class="tm-card"><span class="tm-label">${label}</span>` +
    `<span class="tm-value">${value}</span>` +
    (sub ? `<span class="tm-sub">${sub}</span>` : '') + '</div>';

  $('thermal-metrics').innerHTML = [
    card('Climb (net)', `${d.climb.toFixed(1)} m/s`, `${kts(d.climb)} kt`),
    card('w* (convective)', `${d.wStar.toFixed(1)} m/s`, `${kts(d.wStar)} kt`),
    card('Thermal ceiling', d.workingTop != null ? U.alt(d.workingTop) : '—',
      d.workingTop != null ? `${U.alt(d.band)} band` : ''),
    card('LCL', d.lcl != null ? U.alt(terrain + d.lcl) : '—',
      d.cumulus ? 'cumulus' : 'blue — no cu'),
  ].join('');
}

function renderSdReadout(hr) {
  const el = $('sd-readout');
  if (sdCursorZ == null) {
    el.innerHTML = '<span class="sd-idle">Drag across the sounding to read temperature, dewpoint, wind and shear at any level.</span>';
    return;
  }
  const s = soundingAt(hr, state.forecast.elevation, sdCursorZ);
  const bits = [`<b>${U.alt(sdCursorZ)}</b>`];
  if (s.t != null) bits.push(`T ${s.t.toFixed(1)}°`);
  if (s.td != null) bits.push(`Td ${s.td.toFixed(1)}°`);
  if (s.t != null && s.td != null) bits.push(`spread ${(s.t - s.td).toFixed(1)}°`);
  if (s.spd != null) bits.push(`${U.wind(s.spd)} ${s.dir != null ? U.compass(s.dir) : ''}`);
  if (s.inversion) bits.push('<span class="sd-warn">inversion</span>');
  if (s.shear > 25) bits.push(`<span class="sd-warn">shear ${Math.round(s.shear)}/km</span>`);
  el.innerHTML = bits.join(' · ');
}

/** Pointer y on the sounding canvas → altitude MSL. */
function wireSounding() {
  const cv = $('sounding');
  const at = (clientY) => {
    if (!sdGeom) return;
    const r = cv.getBoundingClientRect();
    const y = clientY - r.top;
    const f = 1 - (y - sdGeom.padT) / sdGeom.plotH;
    sdCursorZ = sdGeom.zMin + (sdGeom.zMax - sdGeom.zMin) * Math.max(0, Math.min(1, f));
    renderSounding();
  };
  let dragging = false;
  cv.addEventListener('pointerdown', (e) => {
    dragging = true; cv.setPointerCapture(e.pointerId); at(e.clientY); e.preventDefault();
  });
  cv.addEventListener('pointermove', (e) => { if (dragging) { at(e.clientY); e.preventDefault(); } });
  cv.addEventListener('pointerup', () => { dragging = false; });
  cv.addEventListener('pointercancel', () => { dragging = false; });
}

function renderSummary() {
  const day = currentDay();
  const el = $('summary');
  if (!day) { el.innerHTML = ''; return; }
  const v = dayVerdict(day);
  // One verdict lives on the week/day card; this sheet is the forecast for one
  // place, so it states facts: the best climb in the ring, the day in a line.
  const climb = v.summary.maxClimb || 0;
  const pct = Math.min(100, (climb / 3) * 100);
  el.innerHTML = `
    <div class="summary-ring" style="background:conic-gradient(${liftColor(climb)} ${pct * 3.6}deg, var(--track) 0)">
      <span>${climb.toFixed(1)}<small>m/s</small></span>
    </div>
    <div class="summary-text">
      <div class="summary-head">${isToday(day) ? 'Today' : U.dayLabel(day.date)} · ${state.loc.name || 'here'}</div>
      <div class="summary-line">${v.line}</div>
    </div>`;
}

let chartHit = null;

function renderCharts() {
  const day = currentDay();
  if (!day || $('fc-sheet').classList.contains('hidden')) return;
  const terrain = state.forecast.elevation;
  chartHit = drawTimeHeight($('th-chart'), day, terrain, { height: 220, selectedIndex: state.hourIndex });
  const hr = day.hours[state.hourIndex];
  if (hr) drawWindProfile($('wind-chart'), hr, terrain, { height: 220 });
}

function renderChartLegend() {
  const items = [['0.5', 'weak'], ['1.0', ''], ['1.5', 'good'], ['2.0', ''], ['3.0', 'strong']];
  $('chart-legend').innerHTML =
    `<span class="legend-title">Climb (m/s)</span>` +
    items.map(([v, lab]) =>
      `<span class="legend-item"><i style="background:${liftColor(+v)}"></i>${v}${lab ? ' ' + lab : ''}</span>`
    ).join('');
}

/** Four big numbers for the selected hour — the ones you plan a flight on. */
function renderDetail() {
  const day = currentDay();
  const el = $('detail');
  if (!day || state.hourIndex == null) { el.innerHTML = ''; return; }
  const terrain = state.forecast.elevation;
  const hr = day.hours[state.hourIndex];
  const d = deriveHour(hr, terrain);
  const windTop = topWind(hr, terrain);
  const stars = '★'.repeat(d.stars) + '☆'.repeat(5 - d.stars);
  const at = `at ${U.hourLabel(hr.time)}`;

  const cards = [
    ['Thermals', U.climb(d.climb), `<span class="stars">${stars}</span>`],
    ['Up to', d.workingTop != null ? U.alt(d.workingTop) : '—', sub(d.band ? `${U.alt(d.band)} above ground` : 'no lift')],
    ['Clouds', d.cumulus ? U.alt(d.cloudBase) : 'Blue sky', sub(d.cumulus ? 'cumulus base' : 'no cumulus to mark thermals')],
    ['Wind', `${U.compass(hr.windDir10)} ${U.wind(hr.wind10)}`,
      sub(windTop ? `${U.wind(windTop.spd)} up high · gust ${U.wind(hr.gust10)}` : `gust ${U.wind(hr.gust10)}`)],
  ];
  el.innerHTML = `<div class="detail-at">${at}</div>` + cards.map(([k, v, extra]) => `
    <div class="detail-card">
      <div class="dc-k">${k}</div>
      <div class="dc-v">${v}</div>
      <div class="dc-x">${extra || ''}</div>
    </div>`).join('');

  // Only shout about storms when it matters.
  const w = $('od-warn');
  if (d.overdevelopment >= 35) {
    w.hidden = false;
    w.className = 'od-warn' + (d.overdevelopment >= 60 ? ' high' : '');
    w.textContent = d.overdevelopment >= 60
      ? `⚠ Thunderstorm risk high (${d.overdevelopment}%) — land early.`
      : `Storm risk ${d.overdevelopment}% — watch for clouds building up.`;
  } else w.hidden = true;
}

const sub = (s) => `<span class="dc-sub">${s}</span>`;

/** Wind at (nearest pressure level to) the working top. */
function topWind(hr, terrain) {
  const d = deriveHour(hr, terrain);
  const target = d.workingTop || (terrain + 1500);
  let best = null, bestGap = Infinity;
  for (const lv of hr.levels) {
    if (lv.spd == null) continue;
    const gap = Math.abs(lv.z - target);
    if (gap < bestGap) { bestGap = gap; best = lv; }
  }
  return best;
}

function syncSlider() {
  const day = currentDay();
  const slider = $('hour-slider');
  if (!day) return;
  slider.min = '0';
  slider.max = String(day.hours.length - 1);
  slider.value = String(state.hourIndex ?? 0);
  updateHourReadout();
}

function updateHourReadout() {
  const day = currentDay();
  if (!day || state.hourIndex == null) return;
  const hr = day.hours[state.hourIndex];
  $('hour-label').textContent = U.hourLabel(hr.time);
}

function isToday(day) {
  return day.dayKey === new Date().toLocaleDateString('en-CA');
}

/**
 * The day in plain words — the one thing a pilot wants first.
 * → {score, word, head, line}
 */
function dayVerdict(day) {
  const terrain = state.forecast.elevation;
  const s = summariseDay(day.hours, terrain);
  const score = s.best ? s.best.flyable.score : 0;
  const word = s.best ? s.best.flyable.label : 'No data';
  const when = isToday(day) ? 'Today' : U.dayLabel(day.date);
  const heads = {
    'Epic': 'Excellent day',
    'Good': 'Good day',
    'Soarable': 'Flyable day',
    'Marginal': 'Weak day',
    'No-go': 'No flying',
  };
  let line;
  if (s.firstSoarable == null || s.maxClimb < 0.5) {
    const hr = s.bestHour;
    const windy = hr && (hr.wind10 ?? 0) > 28;
    line = windy ? `Too windy (${U.wind(hr.wind10)}).` : 'No usable thermals expected.';
  } else {
    const win = `${String(s.firstSoarable).padStart(2, '0')}:00–${String(s.lastSoarable + 1).padStart(2, '0')}:00`;
    line = `Thermals ${U.climb(s.maxClimb)} up to ${U.alt(s.maxTop)} · best ${win}`;
    const hr = s.bestHour;
    if (hr && hr.wind10 != null) line += ` · wind ${U.compass(hr.windDir10)} ${U.wind(hr.wind10)}`;
  }
  return { score, word, head: `${when}: ${heads[word] || word}`, line, summary: s };
}

// ── flyability colour ─────────────────────────────────────────────────────────
function flyColor(score) {
  if (score >= 75) return '#7cc143';
  if (score >= 55) return '#a7c957';
  if (score >= 35) return '#f2c14e';
  if (score >= 18) return '#ef7d3b';
  return '#8a93a6';
}

// ── status banner ─────────────────────────────────────────────────────────────
function setStatus(msg, kind, onClick) {
  const el = $('status');
  el.textContent = msg;
  el.className = `status ${kind}`;
  el.onclick = onClick || null;
  el.style.cursor = onClick ? 'pointer' : 'default';
}
function clearStatus() { $('status').className = 'status hidden'; }

// ── events ────────────────────────────────────────────────────────────────────
function onMapPick(p) {
  // In plan mode a tap drops a turnpoint instead of moving the forecast point.
  if (Plan.isActive()) { Plan.addWaypoint(p.lat, p.lon); return; }
  XMap.setSpot(p);
  reverseLabel(p.lat, p.lon).catch(() => '').then((name) => {
    setLocation({ name: name || `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`, lat: p.lat, lon: p.lon }, { fly: false });
    openSheet();
  });
}

function setLocation(loc, { fly = true } = {}) {
  state.loc = { name: loc.name, lat: loc.lat, lon: loc.lon };
  Loc.saveLast(state.loc);
  renderLocName();
  if (fly) XMap.flyTo(state.loc);
  else XMap.setSpot(state.loc);
  scheduleRefresh();
}

function openSheet() { $('fc-sheet').classList.remove('hidden'); renderSheet(); }
function closeSheet() { $('fc-sheet').classList.add('hidden'); }

function wireEvents() {
  // Units (Settings)
  document.querySelectorAll('#units-seg button').forEach((b) => {
    b.onclick = () => { U.setSystem(b.dataset.units); syncUnitsButton(); renderAll(); };
  });

  // Sunlight mode + connection status
  applyTheme(localStorage.getItem('xcsky.sun') === '1');
  $('sun-btn').onclick = () => {
    const sun = $('sun-btn').getAttribute('aria-pressed') !== 'true';
    localStorage.setItem('xcsky.sun', sun ? '1' : '0');
    applyTheme(sun);
  };
  addEventListener('online', () => { renderConnBadge(); refreshAll(true); });
  addEventListener('offline', renderConnBadge);
  renderConnBadge();
  $('model-select').onchange = (e) => {
    state.model = e.target.value;
    localStorage.setItem('xcsky.model', state.model);
    scheduleRefresh();
  };

  const slider = $('hour-slider');
  slider.oninput = () => {
    state.hourIndex = +slider.value;
    renderOverlay();
    if (!$('fc-sheet').classList.contains('hidden')) { renderCharts(); renderDetail(); renderSounding(); }
  };

  $('fc-close').onclick = closeSheet;
  $('fc-sheet').addEventListener('click', (e) => { if (e.target === $('fc-sheet')) closeSheet(); });

  // Tap/drag the time-height chart to select an hour.
  const th = $('th-chart');
  const pick = (clientX) => {
    if (!chartHit) return;
    const rect = th.getBoundingClientRect();
    state.hourIndex = chartHit.hourAtX(clientX - rect.left);
    $('hour-slider').value = String(state.hourIndex);
    renderOverlay(); renderCharts(); renderDetail(); renderSounding();
  };
  th.addEventListener('pointerdown', (e) => { pick(e.clientX); th.setPointerCapture(e.pointerId); });
  th.addEventListener('pointermove', (e) => { if (e.buttons) pick(e.clientX); });

  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(renderCharts, 150); });

  document.addEventListener('pilots', (e) => {
    const { count, off } = e.detail;
    state.pilotNote = off || !count ? '' : `${count} flying now`;
    renderMapNote();
  });

  document.addEventListener('needkey', (e) => {
    const which = e.detail.which === 'airspace' ? 'The airspace map' : 'Webcams';
    closeSheets();
    openSheetEl('set-sheet');
    const target = e.detail.which === 'airspace' ? $('openaip-key') : $('windy-key');
    target.scrollIntoView({ block: 'center' }); target.focus();
    setStatus(`${which} needs a free key — paste it here, or add an airspace file above`, 'loading');
    setTimeout(clearStatus, 4000);
  });

  // Generic sheets: Layers + Settings (✕, or tap the dimmed backdrop)
  $('layers-btn').onclick = () => { renderLayerChips(); syncSwitches(); openSheetEl('layers-sheet'); };
  $('set-btn').onclick = () => { syncUnitsButton(); openSheetEl('set-sheet'); };
  document.querySelectorAll('.sheet').forEach((sh) => {
    sh.addEventListener('click', (e) => { if (e.target === sh) sh.classList.add('hidden'); });
    sh.querySelectorAll('.sheet-x').forEach((x) => { x.onclick = () => sh.classList.add('hidden'); });
  });

  // Map overlays (live pilots, KK7, stations, airspace, webcams)
  document.querySelectorAll('[data-ov]').forEach((b) => {
    b.onclick = () => {
      const on = !XMap.overlayOn(b.dataset.ov);
      XMap.setOverlay(b.dataset.ov, on);
      syncSwitches();
    };
  });
  document.querySelectorAll('#base-seg button').forEach((b) => {
    b.onclick = () => { XMap.setBase(b.dataset.base); syncSwitches(); };
  });

  // Overlay toggles (stack over the colour field)
  $('wind-toggle').setAttribute('aria-pressed', String(state.windOn));
  $('conv-toggle').setAttribute('aria-pressed', String(state.convOn));
  $('wind-toggle').onclick = () => {
    state.windOn = !state.windOn;
    localStorage.setItem('xcsky.wind', state.windOn ? '1' : '0');
    $('wind-toggle').setAttribute('aria-pressed', String(state.windOn));
    renderOverlay(); renderLegend();
  };
  $('conv-toggle').onclick = () => {
    state.convOn = !state.convOn;
    localStorage.setItem('xcsky.conv', state.convOn ? '1' : '0');
    $('conv-toggle').setAttribute('aria-pressed', String(state.convOn));
    renderOverlay();
  };
  $('flow-toggle').setAttribute('aria-pressed', String(state.flowOn));
  $('flow-toggle').onclick = () => {
    state.flowOn = !state.flowOn;
    localStorage.setItem('xcsky.flow', state.flowOn ? '1' : '0');
    $('flow-toggle').setAttribute('aria-pressed', String(state.flowOn));
    renderOverlay();
  };

  // Tools
  $('day-back').onclick = showWeek;
  $('dc-forecast').onclick = () => {
    const d = week[state.dayIndex];
    if (d && d.launch) {
      setLocation({ name: d.launch.name || 'Best launch', lat: d.launch.lat, lon: d.launch.lon }, { fly: false });
    }
    openSheet();
  };
  $('tk-btn').onclick = toggleTakeoffs;
  $('plan-btn').onclick = togglePlan;
  $('routes-toggle').onclick = toggleRoutes;
  $('locate-btn').onclick = async () => {
    setStatus('Getting your location…', 'loading');
    try {
      const loc = await Loc.geolocate();
      clearStatus();
      setLocation(loc);                        // flies the map to you + refetches
    } catch (err) { setStatus(err.message, 'error'); setTimeout(clearStatus, 2500); }
  };
  $('plan-undo').onclick = () => Plan.undo();
  $('plan-clear').onclick = () => Plan.clear();
  $('plan-done').onclick = () => { if (Plan.isActive()) togglePlan(); };
  $('task-toggle').onclick = () => {
    const body = $('task-body');
    const open = body.classList.toggle('hidden') === false;
    $('task-toggle').setAttribute('aria-expanded', String(open));
    if (open) refreshProfile();
  };
  $('plan-radius').oninput = (e) => {
    const r = +e.target.value;
    $('plan-radius-val').textContent = r >= 1000 ? `${(r / 1000).toFixed(1)} km` : `${r} m`;
    Plan.setRadius(r);
  };

  wireLocationSheet();
  wireAirspaceImport();
  wireSounding();
  $('cmp-load').onclick = loadComparison;
  // The sounding sits in a folded section: draw it when it's opened (a folded
  // canvas has no width to draw into).
  document.querySelector('details.more').addEventListener('toggle', (e) => {
    if (e.target.open) renderSounding();
  });
}

function syncUnitsButton() {
  document.querySelectorAll('#units-seg button').forEach((b) =>
    b.classList.toggle('active', b.dataset.units === U.getSystem()));
}

/** Reflect every on/off switch in the Layers sheet. */
function syncSwitches() {
  document.querySelectorAll('[data-ov]').forEach((b) =>
    b.setAttribute('aria-pressed', String(XMap.overlayOn(b.dataset.ov))));
  document.querySelectorAll('#base-seg button').forEach((b) =>
    b.classList.toggle('active', b.dataset.base === XMap.getBase()));
  $('wind-toggle').setAttribute('aria-pressed', String(state.windOn));
  $('flow-toggle').setAttribute('aria-pressed', String(state.flowOn));
  $('conv-toggle').setAttribute('aria-pressed', String(state.convOn));
  $('tk-btn').setAttribute('aria-pressed', String(state.takeoffsOn));
  $('routes-toggle').setAttribute('aria-pressed', String(state.routesOn));
}

function renderMapNote() {
  $('map-note').textContent = [state.tkNote, state.pilotNote].filter(Boolean).join(' · ');
}

function openSheetEl(id) { $(id).classList.remove('hidden'); }
function closeSheets() { document.querySelectorAll('.sheet').forEach((sh) => sh.classList.add('hidden')); }

// ── location sheet ────────────────────────────────────────────────────────────
function wireLocationSheet() {
  const sheet = $('loc-sheet');
  const open = () => { sheet.classList.remove('hidden'); renderSaved(); };
  const close = () => { sheet.classList.add('hidden'); $('search-results').innerHTML = ''; $('search-input').value = ''; };
  $('loc-btn').onclick = open;
  $('loc-close').onclick = close;
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });

  let searchT = null;
  $('search-input').addEventListener('input', (e) => {
    clearTimeout(searchT);
    const q = e.target.value;
    searchT = setTimeout(async () => {
      if (q.trim().length < 2) { $('search-results').innerHTML = ''; return; }
      try {
        const results = await Loc.search(q);
        $('search-results').innerHTML = results.map((r, i) =>
          `<button class="result" data-i="${i}">${r.name}</button>`).join('') || '<div class="result-empty">No matches</div>';
        $('search-results').querySelectorAll('.result').forEach((b, i) => {
          b.onclick = () => { setLocation(results[i]); close(); };
        });
      } catch { $('search-results').innerHTML = '<div class="result-empty">Search failed</div>'; }
    }, 350);
  });

  $('use-gps').onclick = async () => {
    setStatus('Getting your location…', 'loading');
    try {
      const loc = await Loc.geolocate();
      clearStatus(); setLocation(loc); close();
    } catch (err) { setStatus(err.message, 'error'); setTimeout(clearStatus, 2500); }
  };

  // API keys (airspace / webcams) — stored on-device.
  $('openaip-key').value = localStorage.getItem('xcsky.openaipKey') || '';
  $('windy-key').value = Webcams.getKey();
  $('keys-save').onclick = () => {
    const oa = $('openaip-key').value.trim();
    oa ? localStorage.setItem('xcsky.openaipKey', oa) : localStorage.removeItem('xcsky.openaipKey');
    Webcams.setKey($('windy-key').value);
    XMap.refreshKeys();
    setStatus('Keys saved — enable Airspace / Webcams in the map layers menu', 'loading');
    setTimeout(clearStatus, 2600);
  };
}

function renderSaved() {
  const spots = Loc.loadSpots();
  const list = $('saved-list');
  const cur = state.loc;
  const saveBtn = `<button class="save-current" id="save-current">+ Save “${cur.name}”</button>`;
  if (!spots.length) {
    list.innerHTML = saveBtn + '<div class="result-empty">No saved spots yet</div>';
  } else {
    list.innerHTML = saveBtn + spots.map((s, i) => `
      <div class="saved-item">
        <button class="saved-go" data-i="${i}">${s.name}</button>
        <button class="saved-del" data-i="${i}" aria-label="Remove">✕</button>
      </div>`).join('');
    list.querySelectorAll('.saved-go').forEach((b, i) => {
      b.onclick = () => { setLocation(spots[i]); $('loc-sheet').classList.add('hidden'); };
    });
    list.querySelectorAll('.saved-del').forEach((b, i) => {
      b.onclick = () => { Loc.removeSpot(spots[i]); renderSaved(); };
    });
  }
  $('save-current').onclick = () => { Loc.addSpot(cur); renderSaved(); };
}

// ── service worker ────────────────────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline still fine */ });
  });
}

boot();
