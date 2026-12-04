# Bring-up, one milestone at a time

Start with the no-solder [bench test](bench-test.html) (one module at a
time, flashed from a browser). Then, for the soldered build:

Rule from the brief: **don't flash until the sensors are wired and
confirmed.** Build everything with [assembly.html](assembly.html), do its
meter checks, power on from USB once, and only then flash. The steps below
then verify each part in turn on the running firmware. Anything absent is
reported at boot and skipped, so a fault in one module doesn't block testing
the others.

Serial console: `pio device monitor` (115200, USB CDC). `help` lists the
commands, `health` shows what's alive.

## 0. Toolchain (any time) and first flash (once wired)

```sh
make test          # 81 cases, 0 failed
pio run            # real ESP32 build: SUCCESS, about 32 % RAM, 22 % flash
```

`pio run` only builds; it doesn't touch the board. It's been verified with
the pinned toolchain (espressif32 6.9.0 / Arduino-ESP32 2.0.17, NimBLE 1.4.3,
RadioLib 7.4.0), with no warnings from this code.

After assembly.html's checks pass, flash once: `pio run -t upload`. If it
can't find the board, hold BOOT, tap RESET, release BOOT and retry. Then
`pio device monitor`.

**Selftest.** Fifteen seconds after boot the firmware prints one PASS/FAIL
line per part (baro, humidity, imu, gnss, lora, ble, files) with the likely
cause of any FAIL, then beeps (three short beeps if all passed, the error sound if
not). Type `selftest` to repeat it. Fix every FAIL before going on. GNSS
passes as soon as NMEA arrives; a fix is step 3. The 1 Hz status line is off
by default; `show fc` turns it on.

## 2. BME280: altitude, vario, temperature, humidity

* `i2c` → `0x76 (BME280?)`
* reboot → `BME280     ok at 0x76 (pressure, temperature, humidity)` (or `selftest`)
* `show baro` → pressure about 1013 hPa less ~12 hPa per 100 m of
  elevation, steady to about ±3 Pa
* `show fc` → `vario` within ±0.15 m/s on the desk. Lift the board 1 m:
  a short climb and the beeps.
* `qnh 1016` (today's QNH) → `alt` reads the field elevation.
* `air` → temperature, RH and dew point. Compare with a weather app. The
  temperature reads a little high and the dew point should be close.

## 3. L76K: position and fix

Antenna attached, outside or at a window.

* `health` → `gnss: L76K`, with the fix count rising.
* `show nmea` → raw `$GNGGA` / `$GNRMC` sentences, five per second.
* `show gnss` → `fix 3` with 6+ satellites within about a minute. Position
  matches a phone map.
* The LED goes from a slow blip (searching) to a 3-second heartbeat (ready).

## 4. LSM6DS3: accel and gyro

* `i2c` → also `0x6A (LSM6DS3?)`
* reboot → `LSM6DS3 ok (WHO_AM_I 0x69)` or `0x6A` (the TR-C version)
* `show imu` → flat on the desk, `a` ≈ (0, 0, +9.8), gyro under ±1 dps.
  Rotate it: the gyro axis follows.

## 5. XCTracer Maxx II over BLE

In `XCTracerConfig.txt`, set the BLE protocol to XCTRC (or LK8EX1).

* `health` → `xctracer: connected <addr>` within ~10 s, the sentence count
  rising and `bad` staying at 0.
* `show xct` echoes raw sentences. **Save a few minutes of this to a file**:
  it's the format `build/sim --xct` replays.
* **Phone test**: with this unit connected, try connecting XCTrack on the
  phone to the XCTracer. Note whether both can hold the link.

## 6. Buzzer and LED

* `tone 2700` → loud (the buzzer's resonance). `tone 0` → off.
* `vario 1.5` / `vario -3` / `vario` (back to live) → climb beeps / sink tone.
* `beep stay`, `beep glide`, `beep msg` → the cue jingles.
* `vol 0…3`, `mute`.
* Remote stand-in: in nRF Connect, write `+` to characteristic `…0002` →
  MC up blip.

## 7. LoRa / FANET

Receiving needs no legal clearance:

* With a GPS fix the zone is checked every 30 s. Near other pilots' FANET
  devices, `[fanet] rx type 1 …` lines show their positions.

Transmit, **only after the legal check**: set `-DPG_LORA_TX_ENABLED=1`,
rebuild, `tx arm` after each boot, then `send hello`.

## 8. Cloud base in flight (after the first flights)

* Fly a few thermals. `air` (or the remote's status button) shows `cloud base
  ~N m (from thermal air)`.
* The first time you're actually at base, type `base` or press the remote's
  at-base button. That learns the case's warm bias, and from then on the
  estimate should hold within about ±150–250 m.
* After a few long glides through 250 m or more of altitude, `air` also shows
  the lapse rate: above 8.5 °C/km is unstable (good thermals), below 6.5 is
  stable.
