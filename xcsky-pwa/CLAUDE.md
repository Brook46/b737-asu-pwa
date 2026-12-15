# Sky Monkeys — app notes

"Sky Monkeys": free soaring/XC weather, map-first (SkySight-style).

Main screen is a full-map gridded forecast overlay (batched multi-point Open-Meteo → climb/top/base/wind layers, 7-day time scrub), plus KK7 thermal/skyways overlays, live pilots via OGN, and a tap-anywhere point forecast (time-height plot) in a bottom sheet.

Entirely keyless: Open-Meteo weather, Leaflet + Esri/OpenTopoMap tiles, thermal.kk7.ch overlays, live.glidernet.org pilots. No worker, no key, no build step.

## Screen layout (v21 — "simple and easy to understand")

The pilot asked for simple over feature-dense. Keep the main screen to:
- **Top:** place chip (opens the place sheet) + Settings gear. Two labelled actions under it: **Where to fly** (best takeoff + Safe/Balanced/Go far routes) and **Plan a task**.
- **Bottom dock:** "Map: <layer> ▾" button (opens the Layers sheet), legend, then the **verdict card** — the day in words ("Today: Good day" + "Thermals 1.8 m/s up to 2300 m · best 12:00–15:00 · wind …"); tap → forecast sheet. Day tabs show a word (Good / Weak / No-go). The hour slider shades the soarable window green.
- **Layers sheet** holds every map option with a one-line explanation (colour layer radio, wind, takeoffs/routes/pilots/KK7, stations/airspace/webcams, base map). No Leaflet layers control — `map.js` exposes `setOverlay/overlayOn/setBase`.
- **Settings sheet:** sunlight mode, units, weather model, airspace file, optional keys.
- **Forecast sheet:** verdict → 4 big numbers (Thermals, Up to, Clouds, Wind) → storm warning only if ≥35 % → day chart. Sounding, model comparison and w*/LCL in knots live under a folded "More detail".

New features go in a sheet, not on the map. Plain words over jargon on the main screen.
