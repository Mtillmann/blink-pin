// Blinks a six-digit PIN with an LED, so that the blink-pin web component can read it with a camera.
// Only calculates when the LED has to be on; switching it is up to you, so it works with every kind of LED.
//
//   blink_pin_t blink;
//   blink_pin_start(&blink, 739214, millis());
//   // then again and again, at least every 20 ms:
//   digitalWrite(LED, blink_pin_is_on(&blink, millis()));
//
// Use a red, yellow, green or blue LED: the scanner does not see white, turquoise or purple light.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define BLINK_PIN_BIT_MS 200
#define BLINK_PIN_BITS 43 // in one round

typedef struct {
  uint64_t round; // all bits of one round, the first one is the highest
  uint32_t start_ms;
} blink_pin_t;

// All bits of one round: start (6 on, 2 off), then PIN (20 bits) and CRC-8 (8 bits),
// highest bit first, with one "off" bit after every 4 bits. pin: 0 to 999999.
uint64_t blink_pin_encode(uint32_t pin);

// Starts with a new PIN. now_ms: any clock that counts milliseconds.
void blink_pin_start(blink_pin_t *blink, uint32_t pin, uint32_t now_ms);

// Whether the LED has to be on now. The PIN repeats until you stop asking.
bool blink_pin_is_on(const blink_pin_t *blink, uint32_t now_ms);

#ifdef __cplusplus
}
#endif
