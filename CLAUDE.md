# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

A suite of vanilla-JS Progressive Web Apps for a 737 pilot, all served from one GitHub Pages site (`https://brook46.github.io/b737-asu-pwa/`). No bundler, no framework, no build step — plain HTML/CSS/ES-modules with a service worker per app.

- **Root** (`index.html`, `app.js`) — Airspeed Unreliable QRH quick-reference (see README.md)
- **flight-card-pwa/** — flight card with roster OCR, weather (TAF/METAR), logbook, calendar sync; the most complex app (`modules/` holds ~30 ES modules). Default bottom bar: Brief, In flight, PA, ASU, Notes, Ride (`modules/tabbar.js`; the pilot can change it). `modules/pages.js` (Settings → Pages) hides parts of the header, Brief and In flight with `off-<id>` body classes: a new page part gets an entry there and a rule in `app.css`. Screens: Brief (crew, flight times, both ends' weather, then the rest of the data card as folded groups, History), Checklist (a page on a phone, the right-hand side on an iPad; an icon makes it a floating window that stays on top of every screen until switched back), In flight (Route info, docked between the bars), PA, ASU, Notes (the pilot's own named notes, `fc.state.myNotes`, with the airport notes' highlighter brush). Logbook (with search) is in the ••• menu. `modules/phase.js` picks Brief or In flight, a tap holds for that leg. Settings is status rows. Route info (diversion airports rated 0–10) reads `data/divdb.json`, built from OurAirports by `scripts/build-divdb.py`; a pasted filed route (Route button; `modules/plan-route.js`, names from `data/fixdb.txt` built by `scripts/build-fixdb.py`) replaces the great circle for the map, CPDLC banner and FDP estimate; its weather/NOTAMs come through the worker's `/routewx` and `/notams` (NOTAMs need worker secrets `FAA_NOTAM_ID`/`FAA_NOTAM_SECRET`). levels in the pasted route (`FIX/N0450F380`) become step marks and the altitude strip above the map (`stepsOf`/`plannedFt`); `modules/spoof.js` is the pilot's list of spoofing FIRs (inside / ahead / out, by time when GPS is far off the route); the rating takes the worse of METAR and TAF and −2 for a medium airport with no ILS in `data/ilsdb.json` (built by `scripts/build-ilsdb.py`). Flight time limits (••• menu, `modules/ftl.js`) checks each FDP, LTT, rest and the cumulative limits against OM A ch. 7.2 (Rev 22) tables
- **duty-cal-pwa/** — duty roster calendar (parses duty-plan PDFs); `kinds.js` is the duty taxonomy. See `duty-cal-pwa/CLAUDE.md`.
- **swap-pwa/** — "Roster Swap": crew flight-exchange board, a **separate app at its own URL**, reading the calendar's roster read-only. See `swap-pwa/CLAUDE.md`.
- **gpws-pwa/** — GPWS warning simulator/trainer
- **pdf-knowledge-pwa/** — PDF study/annotation companion
- **thermals-pwa/** — live in-flight thermals map (has its own separate Cloudflare worker; `config.js` holds its API base)
- **debrief-pwa/** — "Thermal Debrief": post-flight IGC analysis, 3D replay over real terrain, insights and scorecard. See `debrief-pwa/CLAUDE.md`.
- **airline-radar-pwa/** — "Airline Radar": live airline traffic on a map, airliners only, keyless ADS-B. See `airline-radar-pwa/CLAUDE.md`. **Not currently linked from Flight Card** — its radar button points at Flightradar24 while the keyless feeds are unreliable; see `doRadar()` in `flight-card-pwa/app.js` to point it back.
- **xcsky-pwa/** — "Sky Monkeys": free soaring/XC weather, map-first, entirely keyless. See `xcsky-pwa/CLAUDE.md`.
- **sky-club-pwa/** — "Sky Club": toddler-friendly solar system orrery + real-time AR-style sky (point-the-phone star/planet finder), entirely keyless. See `sky-club-pwa/CLAUDE.md`.
- **b737-systems-pwa/** — "737 NG Inside": Innerbody-style 737 NG systems explorer — see-through procedural 3D airplane (vendored three.js), system layers with tappable parts, phase modes, operable schematics with overhead-panel replicas, and a study FMC/CDU with a route-flying sim driving the ND and FMA (nav data: OurAirports via `scripts/build-navdb.py`). Content paraphrased from the FCOM (public site: own words, own drawings, cite sections). Linked from Flight Card's header. See `b737-systems-pwa/CLAUDE.md`.
- **manual-ask/** — "Ask the manuals": the pilot's FCOM / FCTM, added on the iPad from Files, read with pdf.js into IndexedDB and searched offline (MiniSearch over ~220-word passages tagged with page label and section). Opened by Flight Card (••• → Ask the manuals) and 737 NG Inside (Ask). **The manual PDFs never go online** — no manual text in the repo, tests use synthetic text only. Exception the pilot approved (v31): an optional online AI with the user's *own* key (Gemini / OpenAI / Claude / Groq, `modules/online.js`, key in `ma.online` on the device only) — with internet, the question and the few passages found go straight from the iPad to that provider; offline, the on-device model answers. No shared key, never via the worker. Next steps planned: on-device meaning search (embeddings), then an optional on-device AI answer (WebLLM, ≈0.7 GB) that always shows its source pages.
- **line-trim-pwa/** — "Line Trim": paraglider line-trim check against manufacturer check lengths, FNIRSI IR40 laser. **Source of truth is `~/pg-trim`** (its own git repo, tests, library build) — this folder is a published copy: edit there, then re-copy and stamp every module recursively (the stamp script here only covers top-level `modules/*.js`). See `~/pg-trim/CLAUDE.md`.

## Branch & deploy flow

Work on `sky-club`, merge to `main`. GitHub Pages serves `main`. The root `wrangler.jsonc` deploys the Cloudflare Worker (`flight-card-pwa/cloudflare-worker/taf-proxy.js`) automatically on push to `main` via the Cloudflare GitHub integration.

- Live worker: `https://b737-asu-pwa.alonbrookstein.workers.dev` (referenced as `WORKER_BASE` in `flight-card-pwa/modules/proxy.js`). A stale duplicate exists at `b737-asu-pwa.zy7ps9scwm.workers.dev` in another Cloudflare account — never point `WORKER_BASE` at it.
- The worker is API-only (CORS shim for aviationweather.gov + Google Calendar iCal, plus `/logbook/<token>` backed by the `LOGBOOK` KV namespace, and `/access/*`: Google Calendar access requests with a Web Push to the owner, `cloudflare-worker/access.js`; and `/ride?u=<link>`: the crew-transport ride page (appbyweb host only) read for Flight Card's Ride window, `cloudflare-worker/ride.js` — nothing stored); and `/groutes` + `/gmapkey`: Google drive times and the map-only key for every user's Ride window, `cloudflare-worker/groutes.js`, secrets `GOOGLE_ROUTES_KEY` / `GOOGLE_MAPS_KEY`, daily caps in KV — never put a key in the repo. The PWAs themselves are served by GitHub Pages, never by the worker.
- After merging to main, verify with `scripts/check-deploy.sh` (checks every app's index/sw.js plus worker `/healthz` and `/taf`).

### Ship checklist (every app change)

1. **`node scripts/stamp-version.mjs <app-dir> <N>`** — one command for steps 1–2
   below. It stamps `?v=N` onto every relative `.js` import, `index.html`'s
   `app.js`/`app.css`, and `sw.js`'s `CACHE_VERSION` and precache list.
2. New JS modules must be added to the service worker's precache list.
3. `node --check` any edited JS (a PostToolUse hook does this automatically).
4. After merge to main: `scripts/check-deploy.sh`.

### Flight Card: beta first

Flight Card is flown with, so a change goes to the beta copy before the live app:

1. Stamp `flight-card-pwa` as usual, then `node scripts/beta.mjs` runs the
   regression tests (`tests/flight-card.test.mjs`, one per bug the pilot
   reported — add one for every new bug fixed) and, if they pass, copies it to
   `flight-card-beta/` (own cache `fcbeta-vN`, name "Flight Card β", β badge).
2. Commit **only** `flight-card-beta/` (plus scripts/docs). Leave
   `flight-card-pwa/` uncommitted, merge to main. Beta:
   `https://brook46.github.io/b737-asu-pwa/flight-card-beta/`.
3. When the pilot OKs it on the iPad, commit `flight-card-pwa/` and merge —
   that's the promotion. Then re-run `beta.mjs` so beta = live.

In a Safari tab beta shares localStorage with the live app (same origin), but
an iOS Home-Screen app has its own storage: the β icon starts empty and gets
its data from a backup restore (Settings → Backup), and nothing it does
touches the live app's data. Its cache prefix must never start `flightcard-`
(the live worker deletes those on activate). Urgent one-line fixes may skip
beta if the pilot asks.

**Version the whole module graph, never just `app.js`.** Pages serves every file
with `cache-control: max-age=600`, so bumping only the entry point buys a fresh
`app.js` paired with ten-minute-old `modules/*.js`. A module missing an export
its importer names is a `SyntaxError` thrown before any line runs — the entire
graph fails to evaluate, HTML and CSS paint, and nothing else in the app exists.
The symptom is "the new design is there but nothing works", it self-heals after
ten minutes, and it shipped twice before the stamping script existed.

## Running locally

Dev servers are defined in `.claude/launch.json` (one per app; use the preview tools, not raw Bash). `dev-server.py` is a no-cache static server — prefer it over `python -m http.server` because browsers heuristically cache ES modules and serve stale code otherwise.

Regenerate root QRH data: `python3 scripts/parse_qrh.py path/to/QRH.pdf data/` (needs `pypdf`).

## Hard constraints

- **Calendar is pull-only.** The pilot's duty roster comes from secret read-only iCal URLs. Never write to Google Calendar or El Al systems. Calendar sync prunes only *future* legs; past flown legs are the logbook and are kept forever.
- **iOS is the primary target.** Apps run as Home-Screen PWAs on iPad/iPhone Safari. Motion/GPS sensors need a user gesture and a secure context (https or localhost); over plain LAN http use an ngrok tunnel.
- **A boot-time TDZ/ReferenceError in any ES module halts all evaluation past it** — symptom is "some buttons frozen, others work". All apps carry resume-hardening (bfcache reload, long-away reload, freeze detector) except thermals-pwa, which uses a reduced variant (no forced reloads — it must preserve live in-flight map state).
- GPWS logic/displays follow the 737 FCOM (D6-27370-858); don't invent warning behavior — check the FCOM before changing callout logic.
