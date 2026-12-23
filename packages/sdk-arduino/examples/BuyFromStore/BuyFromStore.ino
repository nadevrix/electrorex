// Electrorex - BuyFromStore: press the button and the board buys something with its own money.
// Boards: ESP8266 (NodeMCU, Wemos D1 mini), ESP32.
//
// The store is any contract on Arbitrum with a price and a buy function. This one is
// contracts/src/examples/DemoStore.sol: what you buy arrives in the wallet as an NFT.
// Wiring: button between PIN_BUTTON and GND. The on-board LED turns on when it is paid.

#if defined(ESP32)
#include <WiFi.h>
const int PIN_BUTTON = 0;  // BOOT button on most boards
const int PIN_LED = 2;
#else
#include <ESP8266WiFi.h>
const int PIN_BUTTON = 0;  // FLASH button (D3)
const int PIN_LED = 14;    // D5
#endif
#include <Electrorex.h>

const char* WIFI_SSID = "your-wifi-name";
const char* WIFI_PASS = "your-wifi-password";

ElectrorexDevice board("https://your-gateway.example.com", "username/project/board", "sec_live_...");

const char* STORE = "0x...";      // address of the store
const char* ITEM = "[0]";         // which item to buy
const char* MAX_PRICE = "0.002";  // ETH sent with the purchase

void buy() {
  Serial.println("Buying...");
  ElectrorexResult order = board.wallet.call(STORE, "buy(uint256)", ITEM, MAX_PRICE);
  if (!board.wallet.wait(order)) {
    Serial.println(board.wallet.error());  // e.g. "The action would fail: sold out."
    return;
  }
  Serial.println("Paid. It is ours.");
  digitalWrite(PIN_LED, HIGH);
  delay(2000);
  digitalWrite(PIN_LED, LOW);
}

// The dashboard (or your own server) can ask the board to buy too.
void onCommand(const ElectrorexCommand& cmd) {
  bool known = strcmp(cmd.action, "BUY") == 0;
  board.ack(cmd, known);
  if (known) buy();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  board.onCommand(onCommand);
  board.begin();

  // How much is it? Reading is free and sends nothing.
  JsonDocument price;
  if (board.wallet.read(STORE, "priceOf(uint256) returns (uint256)", ITEM, price)) {
    Serial.print("Price in wei: ");
    Serial.println(price["result"].as<const char*>());
  }
}

void loop() {
  board.loop();

  static bool wasPressed = false;
  bool pressed = digitalRead(PIN_BUTTON) == LOW;
  if (pressed && !wasPressed) buy();
  wasPressed = pressed;
  delay(20);  // debounce
}
