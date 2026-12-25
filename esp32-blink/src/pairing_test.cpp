// Plays the whole way with Web Bluetooth, together with pairing.html:
// the LED blinks a random PIN until a device has paired with it, only then the protected message can be read.
// The PIN is replaced as soon as a pairing has used it, so guessing does not help.
// Hold the BOOT button for 2 seconds to forget all paired devices.
#include <BLEDevice.h>
#include <esp_bt.h>
#include <blink_pin.h>
#include "board.h"

constexpr char SERVICE[] = "7a39138d-3686-44f4-8f68-7ee91477762b";
constexpr char MESSAGE[] = "74eaaaca-f17c-4187-9e5e-892013728f74";
constexpr int BOOT_BUTTON = 0;
constexpr uint32_t PAIRING_TIME_MS = 120000; // then the connection is closed, so that others can try

BLEServer *server;
blink_pin_t blink;
uint32_t pin = 0;
// Written by the Bluetooth task, the loop does everything else
volatile bool connected = false, paired = false, failed = false, used = false;
volatile uint32_t connectedAt = 0;
volatile int reason = 0; // of the last failed pairing, see esp_gap_ble_api.h

class Connection : public BLEServerCallbacks {
  void onConnect(BLEServer *) override {
    connectedAt = millis();
    connected = true;
  }
  void onDisconnect(BLEServer *) override { connected = paired = false; }
};

class Security : public BLESecurityCallbacks {
  uint32_t onPassKeyRequest() override { return pin; }
  void onPassKeyNotify(uint32_t) override { used = true; } // the other side has to enter the PIN now
  bool onSecurityRequest() override { return true; }
  bool onConfirmPIN(uint32_t) override { return false; }
  // Also called when a device comes back that was paired before
  void onAuthenticationComplete(esp_ble_auth_cmpl_t result) override {
    if (result.success) {
      paired = true;
    } else {
      reason = result.fail_reason;
      failed = true;
    }
  }
};

void setParameter(esp_ble_sm_param_t name, uint8_t value) { esp_ble_gap_set_security_param(name, &value, sizeof value); }

void forgetDevices() {
  int count = esp_ble_get_bond_device_num();
  std::vector<esp_ble_bond_dev_t> devices(count);
  esp_ble_get_bond_device_list(&count, devices.data());
  for (int i = 0; i < count; i++) esp_ble_remove_bond_device(devices[i].bd_addr);
}

void startNewPin() {
  used = false;
  pin = esp_random() % 1000000;
  esp_ble_gap_set_security_param(ESP_BLE_SM_SET_STATIC_PASSKEY, &pin, sizeof pin);
  blink_pin_start(&blink, pin, millis());
}

// Lets the radio sleep between its short signals. Off by default in this framework, and then the chip gets hot.
// BLEDevice::init() keeps a controller that is already running.
void startRadio() {
  esp_bt_controller_config_t config = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
  config.sleep_mode = ESP_BT_SLEEP_MODE_1;
  config.sleep_clock = ESP_BT_SLEEP_CLOCK_MAIN_XTAL;
  esp_bt_controller_init(&config);
  esp_bt_controller_enable(ESP_BT_MODE_BLE);
  esp_bt_sleep_enable();
}

void setup() {
  Serial.begin(115200);
  pinMode(BOOT_BUTTON, INPUT_PULLUP);
  startDisplay();

  startRadio();
  BLEDevice::init("blink-pin test");
  BLEDevice::setSecurityCallbacks(new Security());
  setParameter(ESP_BLE_SM_AUTHEN_REQ_MODE, ESP_LE_AUTH_REQ_SC_MITM_BOND);
  setParameter(ESP_BLE_SM_IOCAP_MODE, ESP_IO_CAP_OUT); // "has a display": the LED
  setParameter(ESP_BLE_SM_ONLY_ACCEPT_SPECIFIED_SEC_AUTH, ESP_BLE_ONLY_ACCEPT_SPECIFIED_AUTH_ENABLE);
  setParameter(ESP_BLE_SM_MAX_KEY_SIZE, 16);
  setParameter(ESP_BLE_SM_SET_INIT_KEY, ESP_BLE_ENC_KEY_MASK | ESP_BLE_ID_KEY_MASK);
  setParameter(ESP_BLE_SM_SET_RSP_KEY, ESP_BLE_ENC_KEY_MASK | ESP_BLE_ID_KEY_MASK);

  server = BLEDevice::createServer();
  server->setCallbacks(new Connection());
  BLEService *service = server->createService(SERVICE);
  BLECharacteristic *message = service->createCharacteristic(MESSAGE, BLECharacteristic::PROPERTY_READ);
  message->setAccessPermissions(ESP_GATT_PERM_READ_ENC_MITM); // only after pairing with the PIN
  message->setValue("Hello from your ESP32!");
  service->start();
  BLEDevice::getAdvertising()->addServiceUUID(SERVICE);
  // Every 200 to 250 ms is enough to be found quickly, in steps of 0.625 ms
  BLEDevice::getAdvertising()->setMinInterval(320);
  BLEDevice::getAdvertising()->setMaxInterval(400);
  BLEDevice::getAdvertising()->setScanResponse(true); // the name does not fit next to the UUID
  startNewPin();
  showPin(pin);
  BLEDevice::startAdvertising();
}

void loop() {
  static bool wasConnected = false, wasPaired = false;
  static uint32_t pressed = 0;
  const bool isConnected = connected, isPaired = paired;
  if (wasConnected && !isConnected) {
    if (used) startNewPin();
    BLEDevice::startAdvertising();
  }
  if (isPaired != wasPaired || (wasConnected && !isConnected)) {
    if (isPaired) showText("------");
    else showPin(pin);
  }
  wasConnected = isConnected;
  wasPaired = isPaired;
  setLed(!isPaired && blink_pin_is_on(&blink, millis()));

  if (isConnected && (failed || (!isPaired && millis() - connectedAt > PAIRING_TIME_MS))) server->disconnect(server->getConnId());
  failed = false;

  if (digitalRead(BOOT_BUTTON) == HIGH) pressed = millis();
  if (millis() - pressed > 2000) {
    pressed = millis();
    forgetDevices();
  }

  // Only answers when asked: unread output would fill the buffer and stop the blinking
  if (Serial.available()) {
    while (Serial.available()) Serial.read();
    Serial.printf("%s, PIN %06u, %d paired devices, last failure 0x%02X, %.0f C\n", isPaired ? "paired" : isConnected ? "connected" : "waiting",
                  unsigned(pin), esp_ble_get_bond_device_num(), reason, temperatureRead());
  }
  delay(10); // lets the processor sleep, to stay cool
}
