# Ready-to-flash firmware

`pg-instrument-xiao-s3.bin` is the whole firmware for the XIAO ESP32S3
(bootloader, partition table and app merged), flashed at offset **0x0**.
LoRa transmit is compiled out. Built with `make firmware-bin` from this
branch; rebuild and commit it whenever `src/` or `lib/core/` changes.

Flash it from Chrome or Edge on a computer (Safari can't do Web Serial):
open https://espressif.github.io/esptool-js/, Connect, choose the XIAO's
port, set the address to `0x0`, choose this file, Program. Then open the
Console tab at 115200 baud, or use `pio device monitor`.

Steps with pictures: [docs/bench-test.html](../docs/bench-test.html).
