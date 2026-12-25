// Blinks a fixed PIN in a loop and shows it on the display, to test the camera without Bluetooth.
#include <blink_pin.h>
#include "board.h"

constexpr uint32_t PIN_CODE = 739214;

blink_pin_t blink;

void setup() {
  Serial.begin(115200);
  startDisplay();
  showPin(PIN_CODE);
  blink_pin_start(&blink, PIN_CODE, millis());
}

void loop() {
  setLed(blink_pin_is_on(&blink, millis()));
  // Only answers when asked: unread output would fill the buffer and stop the blinking
  if (Serial.available()) {
    while (Serial.available()) Serial.read();
    Serial.printf("%lu ms, %.0f C, %06u\n", millis(), temperatureRead(), unsigned(PIN_CODE));
  }
  delay(10); // lets the processor sleep, to stay cool
}
