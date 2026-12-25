// Blinks a fixed PIN in a loop with the RGB LED and shows it on the display.
#include <Arduino.h>
#include <SPI.h>
#include <blink_pin.h>

constexpr uint32_t PIN_CODE = 739214;
constexpr uint8_t LED_R = 255, LED_G = 160, LED_B = 0; // yellow: brighter than one color alone; the web app ignores white

constexpr int LED = 38, MOSI_PIN = 45, SCLK_PIN = 40, CS = 42, DC = 41, RST = 39, BACKLIGHT = 46;
constexpr int WIDTH = 320, HEIGHT = 172, OFFSET_Y = 34; // landscape

blink_pin_t blink;

void command(uint8_t code, std::initializer_list<uint8_t> data = {}) {
  digitalWrite(CS, LOW);
  digitalWrite(DC, LOW);
  SPI.transfer(code);
  digitalWrite(CS, HIGH);
  digitalWrite(DC, HIGH);
  for (uint8_t value : data) {
    digitalWrite(CS, LOW);
    SPI.transfer(value);
    digitalWrite(CS, HIGH);
  }
}

void fill(int x, int y, int w, int h, uint16_t color) {
  const int x2 = x + w - 1, y1 = y + OFFSET_Y, y2 = y1 + h - 1;
  command(0x2A, {uint8_t(x >> 8), uint8_t(x), uint8_t(x2 >> 8), uint8_t(x2)});
  command(0x2B, {uint8_t(y1 >> 8), uint8_t(y1), uint8_t(y2 >> 8), uint8_t(y2)});
  command(0x2C);
  digitalWrite(CS, LOW);
  for (int i = 0; i < w * h; i++) SPI.transfer16(color);
  digitalWrite(CS, HIGH);
}

void drawDigit(int digit, int x, int y) {
  static const uint8_t SEGMENTS[] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};
  constexpr int W = 40, H = 88, T = 8;
  const int box[7][4] = {{0, 0, W, T}, {W - T, 0, T, H / 2}, {W - T, H / 2, T, H / 2}, {0, H - T, W, T},
                         {0, H / 2, T, H / 2}, {0, 0, T, H / 2}, {0, (H - T) / 2, W, T}};
  for (int i = 0; i < 7; i++) {
    if (SEGMENTS[digit] >> i & 1) fill(x + box[i][0], y + box[i][1], box[i][2], box[i][3], 0xFFFF);
  }
}

void showPin(uint32_t pin) {
  for (int output : {CS, DC, RST, BACKLIGHT}) pinMode(output, OUTPUT);
  SPI.begin(SCLK_PIN, -1, MOSI_PIN, -1);
  SPI.beginTransaction(SPISettings(40000000, MSBFIRST, SPI_MODE0));
  digitalWrite(CS, HIGH);
  digitalWrite(RST, HIGH);
  delay(50);
  digitalWrite(RST, LOW);
  delay(50);
  digitalWrite(RST, HIGH);
  delay(150);
  command(0x11); // wake up
  delay(120);
  command(0x36, {0x60}); // landscape
  command(0x3A, {0x05}); // 16 bit color
  // Voltages and gamma from the manufacturer's example
  command(0xB0, {0x00, 0xE8});
  command(0xB2, {0x0C, 0x0C, 0x00, 0x33, 0x33});
  command(0xB7, {0x35});
  command(0xBB, {0x35});
  command(0xC0, {0x2C});
  command(0xC2, {0x01});
  command(0xC3, {0x13});
  command(0xC4, {0x20});
  command(0xC6, {0x0F});
  command(0xD0, {0xA4, 0xA1});
  command(0xD6, {0xA1});
  command(0xE0, {0xF0, 0x00, 0x04, 0x04, 0x04, 0x05, 0x29, 0x33, 0x3E, 0x38, 0x12, 0x12, 0x28, 0x30});
  command(0xE1, {0xF0, 0x07, 0x0A, 0x0D, 0x0B, 0x07, 0x28, 0x33, 0x3E, 0x36, 0x14, 0x14, 0x29, 0x32});
  command(0x21);         // this panel needs inverted colors
  fill(0, 0, WIDTH, HEIGHT, 0);
  for (int i = 5; i >= 0; i--, pin /= 10) drawDigit(pin % 10, 8 + i * 52 + (i > 2 ? 4 : 0), 42);
  command(0x29); // display on
  SPI.endTransaction();
  // Dimmed, to stay cool
  ledcSetup(0, 5000, 8);
  ledcAttachPin(BACKLIGHT, 0);
  ledcWrite(0, 50);
}

void setup() {
  Serial.begin(115200);
  showPin(PIN_CODE);
  blink_pin_start(&blink, PIN_CODE, millis());
}

void loop() {
  static bool wasOn = false;
  const bool on = blink_pin_is_on(&blink, millis());
  if (on != wasOn) neopixelWrite(LED, on ? LED_R : 0, on ? LED_G : 0, on ? LED_B : 0);
  wasOn = on;
  // Only answers when asked: unread output would fill the buffer and stop the blinking
  if (Serial.available()) {
    while (Serial.available()) Serial.read();
    Serial.printf("%lu ms, %.0f C, %06u ", millis(), temperatureRead(), unsigned(PIN_CODE));
    for (int i = BLINK_PIN_BITS - 1; i >= 0; i--) Serial.print(blink.round >> i & 1 ? '1' : '0');
    Serial.println();
  }
  delay(10); // lets the processor sleep, to stay cool
}
