# 737 NG Inside — app notes

An Innerbody-style explorer for the 737 NG: pick a system, see where it lives
inside a see-through 3D airplane, tap any part for its page, and switch to an
**operable schematic** with an overhead-panel replica. Visual language is
borrowed from lab.patrickheintzmann.com/demo/demoBee: white studio floor with
a fine grid and vignette, thin leader lines to ring hotspots, black mono tag
chips, phase buttons along the bottom (Ground · Takeoff · Cruise · Approach · Landing).

## Content rules (read before writing any system text)

- **Source:** the 737 FCOM, `~/Downloads/FCOM.pdf` — D6-27370-858,
  **Rev 57, 30 Sep 2025** (`FCOM_737_20220213.pdf` is the older Rev 48; don't
  use it). Systems Description starts at PDF page ~1254; Limitations at 114.
  FCTM: `~/Downloads/FCTM 737 Eff. 14092021.pdf`.
- The FCOM is Boeing-copyrighted and EAR-marked, and this site is public.
  **Write in our own words, draw our own schematics, never paste FCOM text or
  figures.** Numbers are fine and must cite the section (`FCOM 13.20.6`,
  `FCOM L.10` for Limitations).
- Extract chapter text with pypdf/PyMuPDF into the session **scratchpad
  only** — never into this repo.
- Where the fleet differs (e.g. one battery = 30 min vs main + aux = 60 min;
  PTU flap condition), say so rather than picking one.

## Architecture

```
app.js            shell: state per system, selection, phases, view switch
modules/
  airframe.js     procedural 737-800W + geometry helpers (wingPoint, engPoint,
                  fusSection, fusPoint, loft) — metres, +x fwd, +y up, +z right
  scene.js        renderer, grid floor, shadows, solid↔x-ray skin, camera
                  flights, picking, view offset for the sheet (setInsets)
  world.js        makeEnv(): the shared env every system evaluates against —
                  phase scene + the real engines, electrical, hydraulics,
                  flaps, gear, air and ground-cart state (always consulted,
                  so no system assumes power or pressure). app.js and the
                  logic audit harness both use it.
  outside.js      the world around the airplane: exterior lights from the
                  General switches (strobes, beacons, beams, logo…), ground
                  crew / chocks / cones / GPU and air carts at the gate,
                  airflow streaks in flight scaled by TAS
  airlink.js      ties pages to the airframe: LINKS (system/part → movers
                  collections) get a pulsing overlay twin in the system
                  colour; MOTION moves them while the page is open (aileron
                  rolls, rudder sweeps, doors open…). Add new links there
  cockpit-cab.js  flight deck cab: moulded window frames (per-edge margins —
                  deep at the top so frames merge into the crown), 737 NG
                  control column (U-shaped wheel from the FCOM wheel detail:
                  horns rise from a bottom hub, checklist clip in the centre,
                  trim / A/P disengage / PTT on the outboard horn, memory
                  device inboard; the wheel group rolls with bank), hanging
                  rudder pedals with ribbed faces and kick panels, seats,
                  P6 / P18 circuit breakers on the aft bulkhead, door
  cockpit-stand.js control stand: body, top plate with slots and scales,
                  thrust levers (ivory knobs, TO/GA, A/T disengage, reverse
                  levers), speed brake, flap lever (airfoil knob, gates 1 & 15),
                  start levers, parking brake, trim wheels + indicators.
                  Lever angles in degrees, + = forward (SB_ANG, FLAP_ANG);
                  pose(d) follows the switches and the engines' N1
  viewcube.js     Fusion 360-style navigation cube (CSS 3D, matrix3d from the
                  camera each frame): 3×3 hit zones per face → face / edge /
                  corner views, swung round the target (slerp, never through
                  the airplane); drag to orbit; airplane views only
  quickref.js     QRH memory items (steps above the dashed separator of each
                  Quick Action Index checklist), back-cover quick actions,
                  non-normal maneuvers, # limitations and key numbers, plus
                  every number on the system pages. Source QRH/FCOM Rev 57;
                  ~/Downloads/QRH.pdf. Keep action lines exact — re-check
                  against the QRH on every revision
  systems3d.js    builds each system's 3D parts from its build(K); animated
                  flow tubes (shader dashes), unit states on/off/fault
  overlay.js      hotspot rings + leaders + chips; avoids HUD and sheet;
                  number-only chips under 760 px
  sheet.js        part / system / overview pages
  phases.js       the five phases: pose, attitude, environment (env)
  schem-kit.js    schematic SVG pieces (pipe, valve, unit, tank, bus) + the
                  HTML "instructor station" (readouts, failures, sim buttons)
  overhead.js     SVG overhead-panel kit drawn to look like the airplane:
                  bat-handle toggles (guards lift first; closing a guard
                  returns the switch to guardPos), knobs, gauges, LCDs,
                  annunciators styled like the FCOM figures. Panel layouts
                  in schem-<id>.js follow the FCOM chapter's panel figures.
  cockpit.js      3D flight deck (own scene; scene.setMode swaps what the
                  renderer draws). Overhead = every system's panels(O, ctx)
                  rendered SVG → texture; a tap maps uv → panel units →
                  panel.controls[].act(px, py). Texture top points AFT (that
                  is how the pilot sees the forward overhead). DUs/MCP/ISFD
                  are canvases redrawn at 5 Hz from cockpitData() in app.js.
  cockpit-displays.js  PFD, ND, upper/lower DU, MCP, ISFD drawing + typical
                  engine/flight numbers per phase (illustrative)
  cockpit-info.js "what does this do" card text: switch key → part page +
                  its flight-deck entry; levers/screens get short notes
  search.js       full-text index over every system/part page
  notes.js        favourites + highlights (localStorage, per device)
  speech.js       TTS (speakable() expands units/acronyms for reading aloud)
                  + speech recognition, feature-detected; tap fallback
  quizbank.js     study questions per page ({ sys, part|null, q, c[4], a,
                  why, ref }) — our own words; every number cited
  progress.js     per-page status new/seen/learning/learned/review (14 d)
  reader.js       read-along: splits the page on screen into sentences and
                  highlights sentence + word (CSS Custom Highlight API, no
                  DOM changes; paragraph outline fallback)
  learn.js        Learn dashboard, lesson player (reads pages aloud while
                  the 3D view follows), voice quiz (parseAnswer handles
                  letters, phonetics, spoken numbers, answer content)
  sys-<id>.js     one FCOM chapter: content + build(K) + logic
  schem-<id>.js   that chapter's schematic (mount) + export panels(O, ctx)
                  — the overhead panels, shared by schematic and cockpit
  systems.js      the 15 FCOM chapters, all built (v7)
vendor/three.module.min.js   three r169 (MIT), vendored for offline use
```

### System module contract (`sys-<id>.js`)

```js
export default {
  id, num, title, fcom, color,
  anchor: [x,y,z],                 // overview hotspot
  view: { target, dist, dir },     // camera when the system is picked
  phaseQty: true?,                 // phase change resets st.q (fuel)
  overview: { lead, how[], limits[[label,value,ref]], memory[] },
  parts: [{ id, name, at:[x,y,z], lead, how[], deck[[name,text]],
            limits[[...]], fails[], related[] }],
  build(K),                        // K.flow(key, pts, {part,color,r}),
                                   // K.unit(part, shape, {color,glass}),
                                   // K.wingTank(part, side, z0, z1, u0, u1)
  normal(phase) → { sw, fail, q?, mem? },   // procedures' normal config
  evaluate(env, st) → { flows, units, lights, values, buses?, users?, note },
  tick?(dt, st, env) → changed,    // leaks, fuel burn, cabin pressure
  action?(st, key, label, env),    // spring-loaded switches, sim buttons
}
```

- **One state per system** (`{ sw, fail, q, mem }`) drives both views: 3D
  flows read `evaluate().flows[key]`, units read `units[part]`.
- Phase change resets `sw` (and `mem`, and `q` if `phaseQty`) to `normal()`;
  **failures persist** so you can set one and step through the phases.
- `env` from the phase: `eng1, eng2, apu, gpu, air, flaps, alt, wheel, gearDown, phase`,
  then overridden in `world.js` by the real models: engines (eng1/eng2/apu,
  lever1/lever2), fire (cut1/cut2/cutApu), General's carts (gpu, extAir),
  electrical (bus, acPower), flight controls (flaps, stabApCut), gear
  (gearDown, gearLever), air (ductL/ductR/cab), hydraulics (hydA/hydB/…).
- Logic audit: a harness in the session scratchpad evaluated every system in
  every phase plus cross-system scenarios (lever OFF → no NORM steering,
  cold & dark → standby displays / IRS ON DC, A leak → A/P A off). Re-run the
  same idea after logic changes: import world.js + systems.js in node.
- `needsOthers: true` gives `evaluate` an `env.resOf(id)` to read other
  systems' results (warnings six-pack, instruments, FMS, general). Panels can
  read another system with `ctx.resOf(id)` and bind a switch to it with
  `toggle(…, { ctx: ctx.ctxOf(id) })`.
- Lamp values: truthy = on, `'dim'` (blue lights), `'flash'`. A 9th argument
  to `lamp()` makes it a push-light (MASTER CAUTION, MCP buttons).
  `toggle(…, { invert: true })` when the state's 1 is the TOP position.

### Cross-system links worth knowing

- **Warnings** six-pack (`SIXPACK` in sys-warnings.js) maps each annunciator
  to other systems' amber light keys — rename a light key, update it there.
- **Flight Controls** flap/speedbrake and **Gear** position drive the 3D pose
  (`anim.setOverride` in app.js's frame loop).
- **Instruments** `du` formats choose what each cockpit screen draws
  (`DU_OF`/`FORMAT` in cockpit.js); captain screens read `capIas`.
- **Automatic Flight** owns the MCP (three panels on the glareshield) and
  the FMA (`flight.fma/fmaArm/ap` in cockpitData).

## Shipping

- `node scripts/stamp-version.mjs b737-systems-pwa <N>` — it only walks
  `app.js` + top-level `modules/*.js`, so **keep modules flat** (no subfolders).
- OrbitControls lives in `modules/orbit-controls.js` (not vendor/) so that it
  imports three through the same stamped URL as everything else — two URLs
  would load three twice.
- `sw.js` matches `/vendor/` ignoring the query string; new modules must be
  added to `APP_SHELL`.
- Linked from Flight Card's header (`doSystems()` in flight-card-pwa/app.js).

## Doors, exits and slides

`buildDoors()` in airframe.js: curved skin patches over the painted outlines
(`skinPatch`), each on a hinge pivot — entry/service doors (FCOM: integral
slides) hinge on the forward edge and swing forward; overwing exits are
canopy hatches (top hinge, up and out); cargo doors open in and up. Slides
inflate only once their door is mostly open; escape straps run from the AFT
overwing exits to the wing (FCOM 1.40). Driven by `setDoors()` +
`doorsFrame(dt)` from app.js: General's door state, the Show menu
(Doors open / Evacuation) and the Doors page.

## Panels true to the airplane

Panel layouts follow the FCOM controls figures (Rev 57) and the chapter 1
panel-arrangement figures (1.20.24–1.20.33): forward overhead in five columns
with the lights / ENGINE START row at the front; centre forward panel strip
(N1 SET, SPD REF, FUEL FLOW, MFD, AUTO BRAKE, flap gauge, LE FLAPS); gear
lights over the 3D gear lever; HYD BRAKE PRESS on the F/O panel; A/P-A/T-FMC
lights, speedbrake lights and display select across the top of each forward
panel; parking brake and STAB TRIM cutouts flush on the control stand. Aft
electronic panel per the FCOM figure: fire panel across the front (behind the
CDUs), then left VHF 1 / ACP / nav radios / door lock, centre cargo fire /
transponder, right VHF 2 / ACP. Aft overhead behind the forward overhead:
IRS mode select, oxygen, warning tests. Circuit breakers on the aft bulkhead
behind the seats: P6 floor-to-ceiling behind the F/O, P18 at shoulder height
behind the captain (`breakers()` in cockpit-cab.js). Placement is in cockpit.js
(`onMip`, `AFT`, `COLUMNS`, `FRONT_ROW`). Exterior light switches: OFF up.
Kit extras in overhead.js: `knob({grey})`, `fireHandle()`, `placard()`,
`panel(..., {bg})`, `toggle({noLabels})`.

## FMC, CDU, flight sim (v13)

A study FMC you can program and fly — numbers are rough approximations,
labelled "not for operational use" on the CDU.

- `navdb.js` + `data/navdb.json` — OurAirports (public domain) airports with
  runway ends, VOR/DME/NDB navaids; built by `scripts/build-navdb.py` from the
  CSVs at davidmegginson.github.io/ourairports-data. No named fixes, airways
  or procedures, so waypoints are navaids, airports, lat/lon (`N33E034`,
  `N3201.5E03452.1`) or place/bearing/distance (`BGN270/20`, magnetic).
  Magnetic variation comes from the nearest VOR. Loaded ~1 s after boot.
- `fmc.js` — route with a MOD copy (ACTIVATE arms, EXEC makes it active;
  direct-to inserts PPOS), legs (origin runway → waypoints → FFxx 8 NM out
  on the centreline → threshold), V-speeds / VREF / N1 approximations,
  vertical profile (T/C by climb integration, T/D on a 3° path, 318 ft/NM),
  LNAV sequencing (turn anticipation; reversals > 100° fly over). Persisted
  in localStorage `b737inside.fmc`.
- `cdu.js` — pages (IDENT, POS INIT, RTE, DEP/ARR, LEGS, PERF INIT, N1 LIMIT,
  TAKEOFF REF, CLB/CRZ/DES, PROG, APPROACH REF) as a 14 × 24 cell grid with
  colours; `drawCDUScreen` paints it for the 3D CDUs. `cdu-view.js` is the
  floating keypad (physical keyboard works while open).
- `flightsim.js` — kinematic airplane flying the active route: TO/GA roll,
  LNAV at 50 ft, VNAV at 400 ft, VNAV SPD/PTH/ALT, "RESET MCP ALT" at T/D if
  the MCP isn't lowered, LVL CHG / V/S / ALT HOLD / HDG SEL, LOC and G/S
  capture (APP), approach steps via the autopilot's `step` action, flare,
  rollout, go-around if the runway is overflown. It writes the modes into
  the Automatic Flight `mem`, so the FMA and MCP lights are the real ones.
  Auto flaps and gear by speed / distance to go.
- Integration: `makeEnv({ flight })` overrides air / alt / wheel while
  flying; phases change *softly* (`softPhase` — no switch reset); the phase
  buttons stop the sim. ND MAP (`navData()` in app.js → `drawND`) is track
  up with the route, waypoints, runways, T/C, T/D, VNAV deviation; PFD has
  bank, speed / altitude bugs, V1/VR, RA. Cockpit bar: CDU · LINE UP ·
  TO/GA · pause · 1–64× · ND range. The 3D CDUs sit on the forward electronic
  panel beside the lower DU; tapping one opens the keypad.
- Debug: `__app.fmc`, `__app.sim`, `__app.cdu`; `__app.cockpit.screens`.

## Layout true to the airplane (v21)

Checked against the FCOM 1.20 panel figures and reference photos of a 737 NG
flight deck (photos are reference only — never copy their artwork):
- Forward overhead: five columns, the centre one narrow (panel `w: 150`,
  0.11 m): panel lights, equip cooling, exit lights / signs, calls, wipers.
  Door lights and the CVR in column 4. `null` in a COLUMNS list is the blank
  plate that takes the slack, so each column's last panel sits at the front
  edge. Front row: lights L · APU switch · ENGINE START · lights R.
- Aft overhead (AFTOV_COLS, front → aft): blank (LE devices / ELT position),
  IRS, service interphone, oxygen / ENGINE (reverser, EEC) / observer ACP,
  warning tests.
- CDUs on the forward electronic panel either side of the lower DU (FCOM
  1.20.28); the control stand's nose slopes down under them. The aft
  electronic panel starts right behind the stand with the fire panel; blank
  units fill each column to its end.
- Panel kit: `panel(title, h, { w })` for non-300-unit panels; cockpit maps
  taps and textures with `P.w`.

## Cab proportions (v48)

Checked against a 360° panorama of a 737-800 flight deck (reference only —
nothing copied): the design eye is 1.34 m (EYE, every VIEWS eye +0.1), so
the glareshield top (1.14) sits ~17° below the horizon over the nose; the
overhead front edge is at 1.66 (OV_FRONT) right behind the windshield top.
Windows (cockpit-cab.js `windows`): No. 1 wide — each to z ±0.8 at the sill
— so the No. 1 / No. 2 post is outboard of the pilot's eye (z ±0.52); No. 2
and No. 3 from shoulder height (1.10) up to the lining; slim frame tops
(`frameTop` 0.1). `lining()` closes the roof from the overhead's side edges
(z ±0.54, following its slope) to the side walls, so no sky shows. Light
grey sidewalls and frames, dark ceiling lining, black glareshield (the MCP
sits on its front face — keep that face clear). `consoles()`: side consoles
under the side windows with the captain's nose wheel steering tiller, an
oxygen mask box each side and a map light (cockpit-info notes for both).

## Glareshield hood and seats (v64)

Compared against a free CC-BY 737-800 cockpit model on Sketchfab (reference
only — 1.7 M triangles, nothing imported or copied): the glareshield is now a
deep hood (`cockpit.js`, extruded profile): padded lip rolled over the MCP
face (the face is the plane x = 0.744 + 0.32 (y − 1.08) that the MCP, EFIS
and annunciators sit on), top running forward into the windshield sill, ends
sweeping forward and dropping inside the No. 1 frames (width ±0.88). Seats
(`seat()` in cockpit-cab.js) are built from `roundedBox()`: base on tracks,
deep cushion, reclined back with shoulders, lumbar pad and a headrest on
posts, fold-down armrests; `M.seatLeather`.

## Panel viewer and depth (v23)

- Tapping a panel or screen in the cockpit shows its info card with
  **⤢ View panel / View screen** (`panelview.js`): the panel's live SVG
  (`P.svg`, the one rendered into the texture) is moved into a full-screen
  overlay and put back on close; a screen shows its live canvas. Screen picks
  carry `id` (`screens[id]`).
- Depth: overhead.js adds a `drop${id}` shadow to toggles, knobs, push
  buttons, push-lights, MCP keys, caps and fire handles, a `bevel${id}` sheen
  on keys / caps / lamps, and a bezel round every annunciator.

## Recognition cues and maneuvers (v49)

- **Maneuvers** (`quickref.js` MANEUVERS): short `[label, text]` steps, checked against QRH MAN.1.1–1.14
  (e.g. climb RA in landing configuration: A/P + A/T off, max thrust, "FLAPS 15",
  PM flaps 15, positive rate on the altimeter → "GEAR UP"). Recheck the QRH before editing.
- **Cues** (`modules/cues.js`): `CUES[title]` — keyed by the exact card title —
  lists what you see (drawn lamps, fire switches, PFD / ND / engine-display
  sketches), hear and feel, a cockpit `view`, and optionally a `demo`
  `{ fails: [[sys, key]], scen, phase, label }`. Tapping a card shows the cue on
  the left (`#cue-panel`, > 760 px) or inline (phone). "See it in the cockpit"
  calls `nav.demo` → `demoCue()` in app.js: sets the phase, failures and warning
  scenario, switches to the cockpit (`goView`), and shows a Demo bar whose Clear
  undoes them and restores the phase. View `capt` = captain's lights, PFD, ND,
  engines and gear.
- v52: the user did not want to leave for the cockpit view. "Show on the
  panels" opens a **pop-up** (`demoCue` / `closeCuePop` in app.js) holding the
  cockpit's own panel SVGs and DU canvases listed in `CUES[t].show`
  (`['p', sys, panelTitle]` / `['du', screenId]`), reparented while open and
  put back on close. The cockpit is built without entering it
  (`ensureCockpit()`); `cuePop` makes `refresh()` feed it and a 400 ms tick
  calls `cockpit.drawScreens()`. Maneuvers went back to the short
  `[label, text]` card (the user preferred it) with the QRH fixes kept.
- The cockpit's own upper DU (`arcGauge` in cockpit-displays.js) uses the same
  FCOM 7.11 geometry. The PFD outlines the RA pitch area in red; the ND shows
  the intruder (amber circle TA / red square RA, relative altitude, arrow).
- Engine display copied from FCOM 7.11 (Primary Engine Indications): zero at
  3 o'clock, scale runs **clockwise** down and round to ~11 o'clock (N1 0–10
  marks, 100 % ≈ 200°; EGT no numbers, amber + red radials near the top end),
  grey sweep, white pointer, readout boxed in the empty top-right quarter.
  Lettered panel lights vs solid master lenses (FIRE WARN, MASTER CAUTION, red
  gear lights); T-handle fire switches.
- Tapping a card (anywhere but a button or highlight) shows its indications —
  no separate button (the user removed it). "‹ Back to QRH" on the demo bar
  reopens the same card (`backToCue`).
  "Confirm" in memory items is an amber chip.
- Limits tab: the "QRH numbers" section holds only numbers that are NOT in the
  memory items or maneuvers. "By system" skips FCOM L.10 rows (they are on the
  Limits tab) and repeats (same numbers + shared key word).
- Highlights: the colour bar sits **above** the selection, clear of the iOS
  Copy menu; a saved highlight stores which occurrence (`occ`) it was, and the
  text index puts a space between table cells so a label + value selection
  matches.

## Flight sequence — FLOW (v62)

Toolbar **FLOW** (sheet key `flow`, `createFlow` in `flow.js`; data in
`flow-data.js`). Stages after FCOM NP.21 in our own words — M1: Preliminary
preflight (NP.21.1–5), Preflight F/O (.16–28), Preflight Captain (.29–33) +
PREFLIGHT checklist, Before start (.34–38) + BEFORE START checklist; the QRH
NC checklists word for word. Company-only items (ACARS, OPT/OM refs, airport
rules) are left out; tail-specific ones say "some airplanes".
- Step: `who`, `t`, `a`, `why`, `p` [sys, panel title], `set` [[sys, key,
  position label | number]] (inverted toggles — F/D, A/T ARM — use numbers),
  `act`/`acts` [sys, key, label] for spring-loaded switches, `done(q)`.
  Labels resolve to state values through the panel control's `positions`
  (`valueOf`), so check a key's owner system (e.g. spoilers / yaw damper are
  flightcontrols even on the hydraulics panel).
- A set step is done when the airplane is in that state (ticks itself);
  checks are ticked by hand. Watch: "Do it for me" / Play set the switches.
  Do it: "Cold cockpit for this stage" moves the stage's switches away, you
  set them on the panel in the player.
- Player = the cue pop-up pattern: the live panel SVG moved in, controls
  ringed (SMIL-animated circle appended to the panel SVG, removed after);
  `flowLive` makes `refresh()` feed the cockpit panels.
- Next (planned): CDU preflight, exterior walkaround, pushback, engine start,
  before taxi, before takeoff, takeoff (`COMING`).

## Failures, gear, flaps (v57)

- **Failures bar** (`#fail-bar` in the top-left HUD, `renderFailBar()` in
  app.js): every active failure of every system, each chip clears it, "Reset
  all" puts every failed system back to `normal(phase)`. Labels come from
  `FAIL_LABELS` (schem-kit), filled by `P.fail(label, key, otherSys)`.
  Engine failure is ONE failure — the Engines system's `flameout1/2` — set
  from any page with `P.fail('ENG 1 failure', 'flameout1', 'engines')`; never
  add per-system "ENG n fail" keys again (env.eng1 already reaches everyone).
- **Leaks**: `X.leak(x, y, onFn, label)` marks where a leak is (hydraulics
  A EDP side / A common / B / standby, fuel engine 1 line).
- **Gear**: per-gear positions `mem.p.{L,N,R}`, per-gear lights
  (`greenL/redL`…); the Manual gear extension panel (access door + three
  handles, area "Flight deck floor") releases each uplock; fail `noExt`
  stops normal extension. The gear schematic is on the plan view.
- **Flaps** (FCOM 9.20 / QRH): LE devices lead on extension (EXT for 1–5,
  FULL EXT from 10), follow the TE flaps in; `mem.leT` moves in time and
  drives LE FLAPS TRANSIT. Alternate flaps: ARM bypasses the hydraulic drive,
  position DOWN → LE fully out on standby, TE electric ~2 min to 15 (max 15),
  TRANSIT until near 15. Flap load relief 40→30 (163/158 kt), 30→25
  (176/171 kt). The FLAPS indicator is `flapGauge()` in gauges.js (UP at 9
  o'clock, clockwise to 40 at 6 o'clock, FCOM 9.10); the LE DEVICES panel is
  two swept blocks as in the FCOM figure (`P.shape`).
- **Views**: the sheet starts below the toolbar and the cockpit bar sits below
  it too (they covered the view tabs — "can't get back to the airplane").
  Body classes hide what a view doesn't use (Show/Home in schematic, system
  picker and state bar in the cockpit, sim pause/rate unless flying).

## Plan-view schematics and highlights on the real parts (v56)

- `schem-kit` `X.plan(cx, top, scale)`: the airplane from above on the 3D
  model's geometry (`wingLE` / `wingChord` / `fusSection`), returning `P(x, z)`,
  `W(z, u)` (wing point at chord fraction u), `wingQuad`, `stabQuad`. Flight
  controls draws every surface at its real station (stations in the module
  header, from airframe.js): TE flaps run aft with angle, Krueger flaps 1–4 and
  slats 1–8 move forward, spoilers numbered 1–12 per FCOM 9.20 (ground: 1, 6,
  7, 12). Fuel draws the tanks between the spars (main 3.5–15.4 m, surge,
  center) with levels, pumps, manifold on the front spar, crossfeed, spar and
  engine valves where they are.
- `LE devices` annunciator panel (FCOM 9.10, aft overhead, first column of
  `AFTOV_COLS`): solid-lens lights (`'amber solid'` / `'green solid'`).
- `systems3d` `K.skin(part, targets, { color, key })`: tints a copy of the
  airframe's own meshes (movers: flaps, slats, kruegers, ailerons, spoilers,
  elevators, rudder, stab, doors, mains, nose, sleeves), riding on the same
  hinge so it moves with the part; `key` = units key for its own state (each
  door `door_<k>` amber when open). Use it instead of stand-in boxes whenever
  the part exists in airframe.js.

## Engines schematic (v55)

`schem-engines.js`: side-view nacelles (`nacelle()`) replace the boxes; the
centre holds an engine display like the upper DU (N1 over EGT) and lower DU
(N2), drawn with `duDial()` in the FCOM 7.11 geometry. `engineSide()` adds a
second SVG below — the CFM56-7 cut away after the FCOM 7.20.7 power plant
schematic (own drawing): N1 spool blue (fan, booster, LPT), N2 spool orange
(9-stage HPC, HPT), 5th / 9th stage bleed (lit from the air system's
`flows.b1/b2` and `values.highL/highR`), fan air, cowl anti-ice (antiice
`values.tai`), fuel + igniters, and the N2-driven gearbox (starter, IDG, hyd
pump, fuel and oil pumps). A rAF loop spins the spools at N1 / N2 and moves
the air while the SVG is connected. The schematic host gets `schem-tall`
(scrolls); `createSchematic` removes it for other systems.

## Panel lists by flight-deck area (v54)

`overhead.js` `AREA` maps every panel title to its flight-deck area (forward /
aft overhead, glareshield, forward panels, control stand, forward / aft
electronic panel — the same layout cockpit.js places). `createOverhead` writes
the area name before the first panel of each area, with a dashed line when it
changes, so a schematic's panel list shows what sits where. New panel → add its
title to `AREA`. QRH / Supplementary sheets open wider (`.sheet.wide`); a
memory-item row keeps "CONFIRM value" on the item's line (`.qr-r`).

## Takeoff malfunction drill (v26)

`rto.js` (cockpit bar → ⚠ TAKEOFF MALFUNCTION): lines up via `prepareTakeoff(at)`
(app.js — the same line-up as LINE UP, on the FMC origin runway or LLBG 26,
no route needed), TO/GA, and at a random speed from ~5 kt to V2 injects one
item from MALF into the real systems — only items you can SEE: every one
lights FIRE WARN or MASTER CAUTION + its annunciator (checked with the logic
harness); engine failure also shows ENG FAIL (upper DU) and the run-down;
predictive windshear (warnings scenario `pws`, only below 100 kt — FCOM 15.20
inhibit) gives the aural and red WINDSHEAR; or nothing. V-speeds are random
per run (V2 140–165, VR 4–8 below, V1 up to 12 below VR) and drive the PFD
bugs (`sim.ac.v`). Sound (🔊 toggle, `b737i.rtoSound`): fire bell, WINDSHEAR
AHEAD, and the PM callouts 80 knots / V1 / rotate via speech.js `tts`. No
aural for MASTER CAUTION (there is none on the 737). The HUD is hidden
(`body.drill`); only one big STOP button remains — doing nothing is continuing. The drill always uses the captain's seat (view `rto`: both panels, glareshield, runway) and restores the stored seat on exit. STOP → `sim.reject()` (idle,
reversers, max braking, speedbrake UP, A/T off). No decision by VR =
continue. Debrief: malfunction, speed introduced, V1/VR/V2, decision and
reaction time, stopping distance, and the QRH MAN.1.2 decision (below 80 kt
reject for any listed item; 80 kt–V1 only fire, engine failure, predictive
windshear, unable to fly; above V1 continue). Failures are cleared
on exit. sys-warnings now gives the takeoff PWS warning on the roll.

Cockpit runway (v28): while the sim flies near the departure, cockpitData
`out` = { dist, gs, height, runway } → `setRunway` in cockpit.js draws a 45 ×
3,200 m runway (asphalt tile with edge lines and the dashed centreline,
threshold stripes, edge and end lights) that slides past at ground speed
every frame; the ground drops to the real height after lift-off.

## Schematics closer to the airplane (v29)

- Kit (schem-kit.js): `annun(x, y, w, h, label, key, color, {part, big})` — an
  annunciator drawn like the airplane's (dark lens, fills in its colour when
  lit, `'flash'` blinks); `airplane(cx, top, scale)` — a to-scale 737-800 top
  view, nose up, returning `P(fwdX, z)` (airplane metres → schematic units);
  `bind(fn)` for custom drawings. Units tint their fill when on / fault;
  valves show a bright ring open, dim shut. Text class `halo` keeps labels
  readable over the drawing.
- Colour rule: amber and red mean caution / warning only — normal-state flows
  and units use other colours (electric heat teal, suction lime, …).
- Warnings: the glareshield as seen from the seats — captain's FIRE WARN,
  MASTER CAUTION and six-pack on the left, the F/O's mirrored on the right,
  then what feeds each six-pack light, configuration warnings, alerting
  units, PFD alerts and the aural queue.
- Airplane General: every exterior light at its place on the top view, in its
  colour, glowing from its switch (beams for landing / turnoff / taxi /
  wing, blinking strobes and beacons, taxi only with the gear down — as in
  outside.js); doors green / amber on the outline; switch list, signs,
  emergency lights and oxygen as annunciators.
- Fire: zones on the top view (nacelles, APU, wheel well, fwd / aft hold)
  dashed when monitored, amber on overheat / loop fault, flashing red on fire;
  each engine's loops and fire switch on its side. Cargo bottles in the mix
  bay on the forward spar (FCOM 8.20); engine bottle position is schematic.
- Anti-ice: a "heated now" plan inset (cowl lips, three inboard slats,
  windows).

## Supplementary (v46)

Its own toolbar button **SUPP** beside QRH (`quickref.openSupp()`, sheet key
`supp`), one tab per chapter: SP.16 Adverse weather (advisor below) and
SP.2 Air systems — `supp-procs.js` CHAPTERS: procedures run as checklists
(pick one, steps by phase, tap to tick; notes, cautions and "when" lines in
place; tests and less common folded). Add chapters there, step by step.
Highlights work on these sheets: `onChange` in app.js redraws marks in place
for non-system sheets, and `goTo` opens QRH / SUPP for saved highlights.
Airport search (`nav.search`): ICAO, IATA (JFK), ICAO prefix, then a word of
the name or city, biggest airport first; navdb airports carry
`[…, IATA, city]` (scripts/build-navdb.py).
Chapters (v47): SP.2 Air systems, SP.3 Anti-ice (CSFF rules, window heat
tests), SP.7 Engines (ground-air start, crossbleed start, battery start,
manual N1 bugs), SP.12 Fuel (balancing, ground transfer, refueling, checks).
Related procedures: each procedure has `tags` (csff, arrCold, hot, sand,
noApu) and optional `rel` links; cards show "Related" chips across chapters
(`relatedFor`, `procLink`, `data-sp-proc="n:id"`), and the adverse weather
result lists the procedures its answers point to (CSFF → SP.3 + SP.12 ground
transfer; cold arrival → the same; hot / sand → SP.2 no-engine-bleed;
APU inoperative → SP.7 starts + SP.2 cart / unpressurized).
CSFF in the advisor (SP.3.2): wing answer separates lower-wing CSFF,
upper-wing CSFF and other contamination; lower CSFF is allowed at OAT
+4 °C or warmer, no visible moisture and fuel −16 °C or warmer, otherwise
only up to 3 mm; upper CSFF only inside the marked lines under the same
conditions. Visible moisture is asked at any temperature when there is CSFF.

## Supplementary: adverse weather (v44)

SUPP sheet → **SP.16** tab. `supp-advisor.js` is the everyday tool;
`supplementary.js` is the SP.16 summary (21 topics + the two altitude
correction tables), shown folded as reference below the tools.
- Advisor: Departure / In flight / Arrival. One question at a time
  (`flow()` lists them; questions that cannot change the answer are skipped —
  no precipitation question above 10 °C, no fluid question unless de-icing or
  icing). Answers show as chips; tapping a chip re-asks from there. Result:
  decisions first (de-icing, engine and wing anti-ice, takeoff thrust, taxi
  run-up with a "run-up done" timer), then a short sequence by phase, then
  "More notes" folded. Rare departure conditions (engine cold soak, sand)
  are toggles under "Other conditions". In flight is one tick-list.
- Rules (FCOM Rev 57): icing = OAT ≤ 10 °C with visible moisture or
  contaminated ramp/taxiway/runway (SP.16.2) — wing contamination drives
  de-icing, light lower-wing frost ≤ 3 mm is allowed; wing anti-ice on the
  ground unless Type II/IV fluid (Type I does not count, SP.16.5); taxi
  run-up only with engine anti-ice and OAT ≤ 3 °C (30 s / 30 min, plus 1 s /
  10 min in freezing precipitation, SP.16.7); static run-up before takeoff
  whenever engine anti-ice is on (SP.16.9).
- Cold correction: every published altitude through the SP.16.14 table
  (colder row, higher column, linear above 3,000 ft / 900 m), correction
  from 0 °C down. Minimum and missed approach altitudes → FMC LEGS and the
  MCP (next 100 ft); DA / MDA → EFIS MINS (BARO).
- Topic links use the topic title (`topicIdx`), so keep titles in
  supplementary.js stable. SP page refs were checked against the FCOM pages.
- Airport and weather (v45): Departure / Arrival first ask how to fill the
  weather — look up an airport, or enter it by hand — then the airport
  (ICAO or a word of the name — `nav.search` over the OurAirports list,
  which also gives the elevation). `metar.js` fetches the latest METAR from
  metar.vatsim.net (CORS, as Flight Card), falling back to the worker's
  `/metar` (aviationweather.gov), and decodes only the observed part
  (stops at TEMPO / BECMG / NOSIG / RMK): temperature, visibility,
  precipitation in the SP.16.2 categories (fog only at 1,600 m or less;
  FZ-anything or heavy snow = freezing) and the runway state group (deposit
  and depth → dry / wet / contaminated / deep). Those answers are filled in
  and marked METAR on their chips; changing one makes it the user's, and
  Refresh re-reads only the METAR ones. The same airport fills the cold
  correction (temperature, elevation) unless the user typed their own.

## Dimension drawings (v25)

`dims.js`: drafting-style dimensions on the floor around the 3D airplane —
length, wingspan, tailplane span, gear track, wheelbase (flat text, read from
the top view) and the height as a standing dimension (sprite, read from the
side view); a second drawing of the minimum-radius turn (FCOM 1.10:
centre on the main gear axle line at 15.6 m ÷ tan 75° inside, circles with
the FCOM nose / wingtip / tail radii, 180° pavement note). Extents come
from `airframe.skin` only (light beams hang off the airframe root). Shown on
the ground from the Show menu (Dimensions / Turning radius) or while the
Airplane General Dimensions / Turning pages are open (those pages fly to a
top view: part `dir`). Labels use the -800 figures. Note the model's gear
sits ~2.9 m aft of the real one, so the turn drawing is built from the FCOM
numbers, not the model's gear.

## 3D switches, system links (v24)

- Every unguarded toggle, every knob and push button on a cockpit panel is
  real geometry (`build3d` in cockpit.js: hex nut + chrome bat handle, knob
  body + pointer / grey bar knob, button cap) parented to the panel mesh and
  driven by the control's `idx()` / `angle()` / `down()` (overhead.js adds
  `cx, cy` and those accessors to the control records). The textures are
  serialized with class `tex3d`, which hides the flat versions of those
  parts (`.tg-*`, `.kn-*`, `.pb`). Guarded switches stay flat (the guard
  covers them).
- Panel card and full-screen view have a "⇢ <system> system" button that
  selects the system and opens its schematic.
- Airplane General: Dimensions and Turning radius pages (FCOM 1.10).

## Look of the overhead / MCP, seats (v20)

- Overhead: short columns are topped up with blank cover plates
  (`blankPlate` in cockpit.js) so the panel reads as one surface; the base
  is seam grey. Panel grey `.ovh-bg` #747c82.
- Glareshield (v22), outboard → in: FIRE WARN · MASTER CAUTION · six-pack
  (`Annunciator L/R`, `capLight()` caps), EFIS control panel (canvas), MCP.
  The MCP is ONE panel `MCP` (900 × 150 units ≈ 6 : 1, 0.58 m) laid out as
  the FCOM 4.10 figure; `mcpKey()` keys with the green bar under the
  legend; the bank limit is the outer ring behind the heading knob (the
  cockpit picks the smallest control under a tap).
- Seat: CAPT / F/O in the cockpit bar (`cockpit.setSeat`, remembered in
  localStorage `b737i.seat`). Views are defined from the left seat; the F/O
  seat mirrors z.

## FMA and ND rules (v19, FCOM 4.20 / 10)

- Takeoff: F/Ds on, TO/GA → N1 | blank | TO/GA, FD; THR HLD at 84 kt; armed
  LNAV at 50 ft, armed VNAV at 400 ft (A/T stays THR HLD); ARM at 800 ft
  AFE; N1 at thrust reduction (1,500 ft) with VNAV; pitch V2 + 20. CMD in
  the takeoff mode → LVL CHG (window V2 + 20) and HDG SEL.
- Go-around (sys-autoflight `TOGA` in the air): only below 2,000 ft RA, or
  above with flaps out / G/S captured. A/T GA (< 2,000 RA) or N1. A/P stays
  only for a dual A/P with FLARE armed; else it disengages (F/D GA). Roll
  blank (track hold) — no LNAV arm, since the FMC builds no missed
  approach. IAS window blank. Leaving TO/GA: F/D → roll HDG SEL; A/P GA
  pitch first → B drops, CWS R; ALT ACQ ends GA thrust (MCP SPD, window
  reopens on the present speed) and levels single-channel.
- ALT ACQ annunciates outside VNAV (inside VNAV it's silent); ALT ACQ /
  ALT HOLD engage A/T MCP SPD. LVL CHG / VNAV idle descents: RETARD → ARM.
  Leaving VNAV opens the IAS window on the present speed (`spdSync`).
- PFD: mode-change boxes only for 10 s (`boxed`, incl. A/P status); speed
  cursor = FMC target in VNAV / TO/GA, else MCP. ND MAP: heading pointer,
  track line with half-range tick, selected heading bug always (dashed
  line in HDG SEL), curved trend vector (1–3 × 30 s by range), green
  altitude range arc to the MCP altitude.

## State bar (v18)

Under the phase buttons, `statebar.js` shows the airplane's state for the
phase and lets you change it: ALT / SPD sliders (stored in app.js `tweak`,
applied by `makeEnv({ tweak })` and `phaseFlight()` for the displays; reset
on a phase change), flaps, gear (lever lock: no UP on the ground), speed
brake, autobrake, parking brake, engines (instant RUN/OFF via `engState`),
APU, external power and air carts — each writes the same system state the
panels do. In the cockpit view the sim controls stack above it in the same
bottom column. While the flight sim flies, ALT / SPD are read-only.

## Voice

speech.js ranks installed voices (Premium / Natural / Enhanced first, novelty
voices never) and the Learn page has a voice picker with a sample; iOS users
are told to download a Premium voice when only basic ones exist.

## Toolbar

Views on top; then tools (QRH · Learn · Search · Saved) and display (Show ▾ ·
Night · Home). Show menu toggles are stored in localStorage
`b737inside.show`. On a mouse the HUD fades to 42 % over the 3D view and comes
up on hover.

## Engines

CFM56-7B nacelle (`buildAirframe`, "Engine"): inlet ~4 m ahead of the wing
LE, fan nozzle at the LE, core cowl + long plug under the wing, lower half
flattened (`flattenBottom`), ~0.45 m ground clearance. `ENG` moves every
engine-mounted system part with it (engPoint).

## Fuselage windows

Windows and door outlines are painted (`paintLivery`) onto a canvas in the
fuselage's UV space (u nose→tail, v round the section from the belly), from
side-view outlines in metres — they follow the nose curvature exactly. Edit
the `shield` outlines there, not geometry.

## Debugging

On localhost `window.__app = { api, airframe, anim, s3d, states }`, e.g.
`__app.api.flyTo(new __app.api.THREE.Vector3(15,3,0), 14)`.
Dev server: `.claude/launch.json` → "737 NG Inside" (port 8101).

## Milestones

- **M1 (done):** shell, airframe, phases, Electrical, Hydraulics, Fuel, Air.
- **M2 (done, v7):** Flight Controls, Landing Gear, Engines/APU, Fire Protection, Anti-Ice.
- **M3 (done, v7):** Auto Flight, Instruments, FMS/Nav, Warnings (GPWS phrasing
  matches gpws-pwa), Comms, Airplane General.
- Not modelled in 3D cockpit: the door lights panel (not on this fleet's
  overhead figures) — it lives in the schematic view.
- New systems need quiz questions in quizbank.js too, or their pages only
  count as learned by listening.

## leap1b/ — LEAP-1B engine in 3D (published copy)

Linked from the Engines system page (`overview.model3d` in `sys-engines.js`,
rendered by `sheet.js`). **Source of truth is `~/Claude AS/Engine/leap1b`**
(`web/` page, `web_out/` models, Blender pipeline in `tools/web/`). To update:
copy `web/*.js|css|html` and `web/media/` here, copy `web_out/leap1b_{heavy,light}.glb`,
`web_out/manifest.json`, `parts.json`, `web.json` into `leap1b/data/`, then
rewrite `../web_out/`, `../web.json`, `../parts.json` to `data/…` in engine.js
and bump the `?v=` on its local imports and GLB URLs (the stamp script does not
reach this folder). Then stamp the app as usual so the service worker cache rolls.
three.js comes from jsDelivr (import map), so the engine page needs internet.
