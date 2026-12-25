# blink-pin

**[Demo and explanation](https://mtillmann.github.io/blink-pin/)** · **[Pairing test with a real device](https://mtillmann.github.io/blink-pin/pairing.html)**

> **AI agents:** read [llms.txt](https://raw.githubusercontent.com/Mtillmann/blink-pin/main/llms.txt) first. It explains how to use blink-pin and what to watch out for when pairing.

A device without a display blinks a six-digit PIN with its LED, and a web component reads it with the camera.

**Made for devices without a display.** Secure pairing needs a PIN that the device shows to the user. Many small devices have no display for that, but almost all have an LED, so the LED shows the PIN instead.

It is made for pairing with Web Bluetooth: the PIN travels as light instead of over Bluetooth ("out of band"), so only someone who can see the device can pair with it. The component itself only reads six digits, so it also works for other things.

## Parts

| Folder | Content |
| --- | --- |
| `blink-pin` | The web component `<blink-pin>`, no dependencies |
| `index.html` | Explains how it works and shows all options, with a simulated device |
| `pairing.html` | The whole way with a real device, needs the test firmware |
| `esp32-blink/lib/blink_pin` | Small C library that turns a PIN into the blink pattern |
| `esp32-blink` | Test firmware for the Waveshare ESP32-S3-LCD-1.47B |

## Use it in a web app

Install it from GitHub:

```sh
npm install github:Mtillmann/blink-pin
```

```html
<blink-pin action-label="Connect"></blink-pin>
<script type="module">
  import 'blink-pin';
  // Without npm: copy the folder blink-pin into your project and use its path instead
  // import './blink-pin/blink-pin.js';

  const scanner = document.querySelector('blink-pin');
  scanner.addEventListener('pin', (event) => console.log('PIN read:', event.detail.pin));
  scanner.addEventListener('action', (event) => {
    scanner.close();
    // The button was clicked: go on with event.detail.pin
  });
</script>
```

It works in every framework, including React. With server rendering, the server only skips the component, the browser then sets it up.

Without a bundler, import `blink-pin/blink-pin.js` by its path. The camera and Web Bluetooth need HTTPS or localhost.

| Attribute | Effect |
| --- | --- |
| `scan-label="PIN scannen"` | Text of the button that opens the scanner, "Scan PIN" without it |
| `action-label="Connect"` | Shows an additional button with this text after the scan |
| `no-button` | Hides the "Scan PIN" button, for opening the scanner with `open()` |
| `layout` | `fullscreen`, `bottom`, `top-left`, `top-right`, `bottom-left` or `bottom-right`; centered without it |
| `theme="light"` | Light instead of dark |
| `debug` | Sends `debug` events with what the detection sees |

| Event | When |
| --- | --- |
| `pin` | A PIN was read, it is in `event.detail.pin` as a string of six digits |
| `action` | The additional button was clicked, with the PIN in `event.detail.pin` |

`open()` and `close()` open and close the scanner. The scanner stays open after the scan until the user or your app closes it.

[pairing.html](pairing.html) is a complete example with Web Bluetooth: scan, connect, pair, read.

## Use it on a device

```c
#include <blink_pin.h>

blink_pin_t blink;

blink_pin_start(&blink, pin, millis());            // once per PIN, 0 to 999999
set_led(blink_pin_is_on(&blink, millis()));        // again and again, set_led is your own function
```

Use a red, yellow, green or blue LED: the scanner does not see white, turquoise or purple light. Green or blue should work best, because the scanner needs less light for them than for red and yellow.

**Make up a new random PIN for every pairing**, also after a failed one. A fixed PIN can be found out by trying. Blink exactly the PIN that the device uses for the pairing. A web page cannot fill in the system's pairing dialog, so the user pastes or types the PIN there.

## Try it

The demo, at http://localhost:8123/:

```sh
python3 serve.py
```

The whole way with a real device, using [PlatformIO](https://platformio.org):

```sh
cd esp32-blink
pio run -e pairing -t upload   # pairing with a random PIN
pio run -e blink -t upload     # only blinks a fixed PIN, to test the camera
```

Then open http://localhost:8123/pairing.html. For an Android phone on a USB cable, run `adb reverse tcp:8123 tcp:8123` and open the same address on the phone.

On Linux, Web Bluetooth has to be enabled in Chrome, and something has to ask for the PIN. With GNOME, keep Settings > Bluetooth open while pairing.

Hold the BOOT button for 2 seconds to make the board forget all paired devices.

## Blink pattern

Every bit takes 200 ms, and a round of 43 bits takes 8.6 seconds. It repeats until the device stops.

1. Start: 6 bits on, 2 bits off
2. PIN: 20 bits, highest first
3. Checksum: CRC-8 of the PIN's three bytes, polynomial 0x07, start value 0xFF

After every 4 bits of PIN and checksum comes one bit off, so the start can never appear inside.

## Tests

```sh
npm test
```

## Status

The whole way works with an Android phone and the test firmware. Reflections of the LED can still confuse the detection.

## License

MIT, see [LICENSE](blink-pin/LICENSE)
