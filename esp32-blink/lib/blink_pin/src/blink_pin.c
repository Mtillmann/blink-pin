#include "blink_pin.h"

// CRC-8, polynomial 0x07, start value 255, over the PIN as 3 bytes, highest byte first.
// With start value 0, darkness would be a valid 000000.
static uint8_t crc8(uint32_t pin) {
  uint8_t crc = 255;
  for (int shift = 16; shift >= 0; shift -= 8) {
    crc ^= (uint8_t)(pin >> shift);
    for (int i = 0; i < 8; i++) crc = (uint8_t)(crc & 0x80 ? (crc << 1) ^ 0x07 : crc << 1);
  }
  return crc;
}

uint64_t blink_pin_encode(uint32_t pin) {
  const uint32_t data = pin << 8 | crc8(pin);
  uint64_t round = 0xFC; // start
  for (int shift = 24; shift >= 0; shift -= 4) round = round << 5 | (data >> shift & 0xF) << 1;
  return round;
}

void blink_pin_start(blink_pin_t *blink, uint32_t pin, uint32_t now_ms) {
  blink->round = blink_pin_encode(pin);
  blink->start_ms = now_ms;
}

bool blink_pin_is_on(const blink_pin_t *blink, uint32_t now_ms) {
  const uint32_t bit = (now_ms - blink->start_ms) / BLINK_PIN_BIT_MS % BLINK_PIN_BITS;
  return blink->round >> (BLINK_PIN_BITS - 1 - bit) & 1;
}
