# Sky Monkeys — app notes

"Sky Monkeys": free soaring/XC weather, map-first (SkySight-style).

Main screen is a full-map gridded forecast overlay (batched multi-point Open-Meteo → climb/top/base/wind layers, 7-day time scrub), plus KK7 thermal/skyways overlays, live pilots via OGN, and a tap-anywhere point forecast (time-height plot) in a bottom sheet.

Entirely keyless: Open-Meteo weather, Leaflet + Esri/OpenTopoMap tiles, thermal.kk7.ch overlays, live.glidernet.org pilots. No worker, no key, no build step.

## The main answer (v22): which day, when, where

The pilot's goal, in their words: "tell me which day is going to be best, when
and where for XC flight." The bottom card IS that answer — keep it first.

- **Week card** (`modules/week.js` → `planWeek`): one row per forecast day,
  ranked for XC over the area in view. Each row: day (★ on the best), launch,
  launch time → direction, distance; a bar behind the row = distance.
- **Where:** the day's top takeoffs from ParaglidingEarth (worker `/pge`) —
  wind on the launch + thermals; plans from the best 4, keeps the furthest.
  No takeoffs in view → best land grid cells (never sea: Open-Meteo elev 0),
  named "Near <town>" via reverse geocode.
- **When:** longest run of hours with climb ≥ 0.5 m/s AND wind ≤ 28 km/h;
  launch an hour after it switches on.
- **Score:** distance, scaled down by poor launchability and weak climbs —
  a strong tailwind stretching a route on 0.8 m/s is not a good XC day.
- Tap a row → **day card**: "Launch near X at 11:00, fly SE — about 60 km",
  why (climb, top, window, wind), "Or from:" other launches, route on the map
  with hour labels, slider shaded over the window, Forecast → point sheet.
- The map moving re-plans the week (only while the week list is shown — the
  day view stays put while it zooms to its route).
- The forecast sheet states facts for one place (best climb in the ring), it
  does not give a second verdict that could contradict the day card.

## Screen layout

- **Top:** place chip + Settings gear; **Plan a task** (FAI task planner).
- **Bottom dock:** "Map: <layer> ▾" (Layers sheet), then the week / day card.
- **Layers sheet** holds every map option with a one-line explanation. No
  Leaflet layers control — `map.js` exposes `setOverlay/overlayOn/setBase`.
- **Settings sheet:** sunlight mode, units, weather model, airspace file, keys.
- **Forecast sheet:** facts → 4 big numbers → storm warning only if ≥35 % →
  day chart; sounding, model comparison, expert numbers under "More detail".

New features go in a sheet, not on the map. Plain words over jargon.
