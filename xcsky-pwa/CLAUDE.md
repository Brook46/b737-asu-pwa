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

## Flight coach (v26) — AI strategy on the pilot's OWN key
- Day card → "🧭 Flight plan". `modules/ai.js` is Ask the manuals' online.js
  (Gemini / OpenAI / Claude / Groq, streamed, retries on the next model) with
  its own key `localStorage['xcsky.ai']` = {provider, key, model, models, wing}.
  Phone → provider directly; never through the worker; never a shared key.
- `modules/brief.js` builds the data brief (~1.9k tokens): launch (faces,
  launch time, wind on launch), hourly at launch 08–19 (climb, thermal top,
  cloud base, low cloud, wind sfc/800/1500/3000), route points with the
  conditions at that time, other launches, airspace on route (or "no file"),
  and a `not_in_data` list. System prompt forbids inventing places, landing
  fields or numbers; fixed headings; adapts to wing class; Hebrew → Hebrew.
- The ranking (which day/where/when) is NOT the AI's — it stays the app's
  rules. The AI only explains and plans the flight from those numbers.
- Launch weather comes from the nearest LAND grid point (`Grid.sampleLand`):
  a coastal launch's nearest point is often at sea.
- Routes: no doubling back (turn > 100° from the last leg costs), border
  checked at ¼ points, route heading = circular mean (350° + 10° = N).

## Takeoffs, launch side, sea and borders (v25)
- Takeoffs = ParaglidingEarth (worker `/pge`) + OpenStreetMap
  (`free_flying:site=takeoff`, directions from `free_flying:site_orientation`
  or `direction` ranges like "NE-SE"; a range wider than 180° was written the
  other way round) + a bundled OSM snapshot `data/takeoffs-osm.json`, built by
  `scripts/build-takeoffs.py` (`--bbox`, or whole world; `--from-file`). Bump
  its `?d=` date in takeoffs.js and sw.js when rebuilt. Sites without launch
  directions are dropped — we can't tell the right side from the wrong one.
  Live Overpass tries 4 mirrors, 6 s budget (servers are often "at capacity";
  in Dec 2026 only maps.mail.ru answered).
- `/pge` fallback (v29): ParaglidingEarth has served a hosting "Site en
  maintenance" 503 since late Oct 2026. The worker then answers with the DHV
  flying-site DB (keyless, via pg.vrana.cz/xcontest/dhv.php, the Windy pg-mapa
  plugin's backend; ~5,700 launches with usable wind sectors in degrees) in
  PGE's GeoJSON shape, `properties.source: 'dhv'`, header `x-takeoffs-source`.
  PGE is still tried first, so it comes back by itself. Popup link names the
  site's source (ParaglidingEarth / DHV / OpenStreetMap).
- The suggested launch hour must have the wind ON the launch (facing weight
  ≥ 0.6) or be near calm (< 6 km/h); no such hour → site not used that day.
- No known takeoff in the area → "Best air near X — no known takeoff", and the
  day card says which way a slope must face. Never presented as a launch.
- Routes never go over the sea (grid point elev exactly 0 at probe, half-way
  and end of each leg; wide ±75° headings tried before giving up) and, with
  a country/region chosen, never leave it (`Area.inRegion`). The drawn part
  only limits where you launch.

## Flying area (v24) — country/region AND/OR drawn
- Area chip on the week card → Area sheet: search a country or region
  (Nominatim with `polygon_geojson`, keyless; only the typed text is sent),
  and/or "Draw my area" (tap corners; draw bar Undo/Cancel/Done). Both set →
  only the overlap counts (Israel + a drawn north box). `modules/area.js`,
  kept in `localStorage['xcsky.area']`; outside is dimmed on the map.
- The week plans only inside it (`Week.planWeek(sites, days, Area.contains)`);
  takeoffs are fetched for the area's box when ≤ 8°.
- Grid: `covered()` refetches when the view is < 1/6 of the cached grid —
  a region-wide grid has no cells inside a small drawn area.

## Air column (side panel, v24)
- At the day's launch (day view) or the map centre, at the slider hour: height
  scale, thermal band ground → top coloured by climb, ▲ top, cumulus drawn
  from cloud base, wind barbs at their real heights (925/850/700 hPa ≈
  760/1460/3010 m). Tap a barb → that level's wind on the map. ✕ folds it
  to an "▸ Air" tab (`xcsky.colHidden`).

## Clouds in the side views (v24)
- `drawClouds(ctx, clouds)` in chart.js draws every cloud as ONE path:
  dark rim then opaque fill, so overlaps merge and it reads on light and dark.
  Cumulus only with climb ≥ 0.2 (thermals build them); low cloud without
  thermals (night/stratus) is a flat grey layer. Mid/high cloud = strips at
  the top of the time-height chart. Task cross-section shows the thermal band
  and cumulus along the task; airspace is drawn over them (never hidden).

## Screen layout (v27 — Apple look, information as pictures)

The pilot asked for "Apple style … the whole information a pilot needs in a
glimpse, not by text". Keep new information visual (bars, gauges, compass)
and in the existing cards; don't add paragraphs.

- **Look:** Apple system colours/materials. Tokens at the top of app.css
  (`--card` floating material, `--cell` grouped rows in sheets, `--card-2`
  fills, `--green/--mint/--yellow/--orange/--red/--grey`); the sunlight
  theme uses the high-contrast variants. The "Apple look (v27)" block at the
  end of app.css styles every component (sheets with grabber, iOS switches,
  segmented controls, tinted buttons).
- **Top:** place chip, then round buttons: map layers, my position,
  Settings. **Plan a task** under the place chip.
- **Bottom (phone) / left sidebar (≥ 900 px, iPad):** legend capsule (tap →
  layers sheet), then the week / day card. Grabber folds the week to the best
  day (`xcsky.weekMin`).
- **Week row** (Apple Weather 10-day style): day · hour strip 08–19 (bar
  height + colour = climb; flyable window solid, rest faded; outlined bar =
  launch hour) · km in the verdict colour; under it launch · ➤ heading ·
  verdict. No-XC days still show the strip and say why.
  `Week.dayHours(lat, lon, dayKey)` feeds the strips (no-XC days use `spot`).
- **Day view:** title + verdict pill; facts row LAUNCH / FLY / DISTANCE /
  FLYABLE; hour strip (tap an hour → map, air column and gauges follow;
  replaces the slider, which stays hidden for code paths); four gauges for
  that hour at the launch: Thermals (gradient gauge), Height (working top,
  vertical gauge, ☁ if cumulus), Launch (compass: green wedges = the way the
  launch faces, arrow = wind, green ✓ on / red ✗ off the back), Wind at
  heights; "Also" launches in one scrolling line; Flight plan / Full forecast.
- The air column sizes itself to the gap above the card; the day's route is
  fitted after the card has its final height (and right of the sidebar on iPad).
- **Layers sheet** holds every map option with a one-line explanation.
- **Settings sheet:** flight coach, sunlight mode, units, weather model,
  airspace file, keys.
- **Forecast sheet:** facts → 4 big numbers → storm warning only if ≥35 % →
  day chart; sounding, model comparison, expert numbers under "More detail".

New features go in a sheet, not on the map.
