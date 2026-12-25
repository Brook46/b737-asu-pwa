# CLAUDE.md: paraglider-instrument

Firmware and logic for a headless paragliding flight instrument, all-Seeed
parts: XIAO ESP32S3 + Wio-SX1262 kit, L76K GNSS (UART), Grove BME280
(pressure, temperature, humidity, inside the case), Grove LSM6DS3 IMU, Grove
passive buzzer. It sits beside an XCTracer Maxx II and reads its BLE stream.
See README.md for the feature list and docs/ for wiring and bring-up.

This is **not** a PWA. None of the repo-root PWA rules (stamp-version, service
workers, Pages deploy) apply here.

## Layers and rules

* `lib/core/src/` is the logic layer. **No Arduino or ESP-IDF headers, ever.**
  It must build with desktop g++ (`make test`). Sensors come in through
  `BaroSource`/`GnssSource`/`ImuSource`, or as samples pushed into
  `FlightComputer`. Everything audible is a pure state machine
  (`AudioEngine::tick(t)`).
* `src/` is thin hardware glue. Logic that can live in core goes in core, with
  a test.
* Changes to vario, advisor, wind or circling: add or adjust a case in
  `test/test_core.cpp`, and check `build/sim --synthetic` still cues STAY on
  thermal entry and GLIDE as it dies (and no GLIDE after roll-out).
* `WindowAverage<N>` drops samples once full. N must cover window × feed rate.
  Feed long windows at the 5 Hz advisor rate, not at the 25 Hz baro rate.

## Hard constraints

* **LoRa TX stays compiled out** (`PG_LORA_TX_ENABLED=0`) until the user
  confirms it's legal in Israel. Don't flip it, and don't add a TX path that
  bypasses `LoraFanet::send()` (compile gate + runtime `tx arm` + 1 % airtime
  budget).
* FANET zone comes from GPS (`fanet::regionFor`). Israel is `IL918` (918.5
  MHz/BW125), per the FANET reference stack. Don't hard-code 868.
* The XCTracer's firmware is closed. Only read its BLE stream.
* Don't tell the user to flash before the sensors are wired and confirmed
  (docs/bringup.md).
* The barometer is auto-detected at boot (BME280/BMP280, then DPS310). Keep
  that: the user may swap sensors.
* The BME280 is **inside the case**. Its dew point is trustworthy, but its
  temperature reads warm. Cloud base depends on `Atmosphere`'s
  `tempOffset`, which is learned by calibrateAtBase(). Don't present
  cloud-base numbers as accurate before calibration.
* Library versions are pinned exactly in `platformio.ini`, and the code was
  checked against those tags' headers. NimBLE 1.4 trap: never
  `chr->setValue(const char*)`, since the template stores the pointer bytes.
  Use `setValue(ptr, len)`.

## GPS guard, terrain, thermal packs

* **GPS is untrusted by default.** `GnssGuard` decides; FlightComputer only
  uses a fix (position, wind, heading correction, home, clock) when
  `status().gps == GpsState::Ok`. Anything that sends, stores or acts on a
  position (FANET region/tracking/messages, marks) must use the guarded
  `status().pos` / `status().trustedFix` (the last fix the guard accepted):
  never `status().gnss` raw, which can already be spoofed while the state
  still reads Ok (the guard needs three bad fixes to trip). The user
  flies where GPS jamming and spoofing (to Beirut) are routine.
* Guard invariants (each has a test): while trusted, a jump is judged against
  the last TRUSTED fix, not the previous one; coming back from LOST/SPOOFED, a
  fix must be reachable from the last trusted one (300 m + 25 m/s). The
  firmware feeds the guard from one receiver at a time (`loop()` in main.cpp).
* Vario, STAY/GLIDE, circling, cloud base and the thermal assistant must keep
  working with no GPS at all (test: "jammed from takeoff"). The assistant uses
  `assistHeading`, a gyro-only frame; north (`headingValid`) is only claimed
  once GPS has given it.
* Terrain (`*.ter`, `tools/terrain/build_terrain.py`) and the thermal pack
  (`hotspots.pghs`, `sim/pack.html`) live in `data/` → LittleFS
  (`pio run -t uploadfs`). Both optional. `sim/terrain.ter` is a copy of
  `data/gilboa.ter` for the browser simulator; `sim/terrain.png/.json` are the
  same grid for the published artifact, which can't serve binaries
  (`python3 tools/terrain/ter2png.py`). Regenerate both when the terrain changes.
* KK7 hotspot data is CC BY-NC-SA 4.0: keep the attribution in pack.html and
  never bundle KK7-derived packs in the repo. The pack builder's KK7 reader
  is unverified against live data (blocked from the build environment);
  don't describe it as verified until the user confirms a real pack.

## XC advice

* The instrument is for **cross-country** (long XC first, competition tasks
  when loaded). Advice rules and their sources live in `docs/xc-tactics.md`;
  change the doc with the code (`xc.*`, `advisor.*`, `thermal_model.*`).
* Every decision uses the **effective MC** (`status().xc.mc`), not the
  advisor's base MC: band, XC/race and time of day are applied there once.
* The thermal model must stay honest: no TIGHTEN/WIDEN unless every radius
  hypothesis that fits agrees, and nothing before the fit settles. Judge
  changes with `FOLLOW=1` vs `FOLLOW=2` (follows advice vs ignores it) over
  several seeds in `build/sim_native`; following must beat ignoring.
* Sounds are rate-limited in `FlightComputer::runCues`; the device is mostly
  headless, so a new cue must not nag.
* Glide targets are **columns at your arrival height**, never ground triggers:
  `thermalColumnAt()` for sun/KK7 sources, height-difference drift for live
  thermals. `sim_eval_drift` (native) measures prediction vs trigger error.
* Air data: the remote's outside sensor (5-byte `0xA1` frame) wins over the
  case BME280 while fresh; the case offset applies only to the case.

## Display and simulator

* `lib/core/src/display/` draws the optional 400 × 240 Sharp Memory LCD
  (LS027B7DH01) into a 1-bit framebuffer in the LCD's own format. It's pure
  logic; there's no firmware driver yet (the user may never fit the screen).
  Fonts are generated: `python3 tools/fontgen/fontgen.py`.
* `sim/` is the browser simulator. `sim/sim.wasm` is a **committed build
  artifact** of lib/core + `tools/websim/`, so **rebuild it (`make websim`,
  needs `pip install ziglang`) whenever lib/core changes**, or the simulator
  will show stale behaviour. `make websim-native && build/sim_native 30 build
  [inversion m] [gps mode] [at min]` (run from this folder; env SEED=n, FOLLOW=0|1|2, TASK=1) runs the same world natively and writes PBM screenshots.
* Pages: FLIGHT (switches itself: thermal while circling, held through MOVE
  and 10 s after roll-out; glide otherwise, with a side-view strip), SIDE (way
  ahead when gliding; the climb plan, `status().plan`, while circling),
  INFO, PROFILE. Manual pages return to FLIGHT after 20 s or on a cue
  (`display::Model`). Keep them sparse: the user asked for fewer, more
  useful numbers.
* **Every page has a landscape and a portrait layout** (`Canvas::setPortrait`,
  `DeviceInfo::portrait`): a new page or element needs both, checked in
  `build/sim_native` screenshots (`*_l.pbm`, `*_p.pbm`). `docs/screens.md`
  holds the images (`docs/screens/`) and the comparison with Flymaster and
  Naviter; regenerate the images when pages change.
* The simulator's world (`tools/websim/world.h`) is real terrain with ridge
  lift and thermals as rising, drifting bubbles from the true sun-on-terrain
  sources (true wind and time; the instrument computes its own with its
  estimated wind); GPS modes (sim_set 12) jam/spoof it.
  A landing relaunches and starts a new flight on the instrument.
* The simulator's autopilot obeys STAY/GLIDE on purpose. Use it to judge cue
  quality, and fix what it finds in lib/core (with a test), not in the world.

## Bench test and the ready-to-flash file

* `docs/bench-test.html` is the user's no-solder first test: one Grove
  module at a time on the XIAO's pins, flashed from a browser with
  `firmware/pg-instrument-xiao-s3.bin` (merged, offset 0x0). **Rebuild and
  commit that file (`make firmware-bin`) whenever `src/` or `lib/core/`
  changes**, or the user flashes stale firmware.
* Hardware facts, from the user's photo and other firmware for this kit: the
  XIAO seems to come with pins soldered, pointing down (user to confirm); the Wio plugs onto its **top**
  face; the L76K has bare pads. GPIO21 is a button on the Wio (never an
  output), GPIO48 its LED. D0/D2 hold the L76K awake; the buzzer is on D3.
* The browser flasher's console is receive-only: bench steps must not need typing.

## Physical build

* Printed parts are OpenSCAD in `hardware/enclosure/` (parameters at the top
  of each file; sizes marked MEASURE are from listings, not boards in hand).
  After any change run `hardware/enclosure/build.sh` (OpenSCAD; renders via
  xvfb-run) to regenerate `hardware/stl/` and `docs/build/`, and keep every
  part free of OpenSCAD's "not a valid 2-manifold" warning.
* The GNSS patch never goes under the screen board (its ground plane shades
  it). The vent and BME280 stay at the end away from the XIAO (it warms in
  flight; the battery only warms while charging on the ground).
* **The headless case is not printable yet**: `usbZ`/`xiaoStack` assumed the Wio
  under the XIAO. Redraw from the user's measurements.
* Remote buttons: the command bytes live in `lib/core/src/remote.h`
  (`NextPage` 0x0D included); the press map is in docs/physical-build.html.
  The remote's own firmware (XIAO ESP32-C6, Arduino 3.x) doesn't exist yet.

## Commands

```sh
make test                      # desktop tests (must stay green)
make websim                    # rebuild the browser simulator (sim/sim.wasm)
make sim && build/sim --synthetic | --xct capture.txt | [--mc X] [--csv] flight.igc
pio run -e xiao_esp32s3        # firmware build
```
