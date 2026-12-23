// Electrorex - a machine that sells: it waits until its wallet is paid, then it delivers.
// SPDX-License-Identifier: MIT
#include <Electrorex.h>
#if defined(ESP32)
#include <WiFi.h>
#else
#include <ESP8266WiFi.h>
#endif

const char* PRICE = "0.0005";  // ETH
const int PIN_DISPENSER = 2;

ElectrorexDevice board("https://your-gateway.example.com", "you/my-project/battery-machine", "sec_live_...");

void setup() {
  Serial.begin(115200);
  pinMode(PIN_DISPENSER, OUTPUT);
  WiFi.begin("YOUR_WIFI", "YOUR_WIFI_PASSWORD");
  board.begin();

  Serial.print("Pay ");
  Serial.print(PRICE);
  Serial.print(" ETH to ");
  Serial.println(board.wallet.address());  // show it as a QR code, or give it to another board
}

void loop() {
  board.loop();

  // Asks for a few seconds and goes on. A payment that arrives in between still counts.
  if (board.wallet.waitForPayment(PRICE, nullptr, 5000)) {
    Serial.println("Paid, here it goes");
    digitalWrite(PIN_DISPENSER, HIGH);
    delay(500);
    digitalWrite(PIN_DISPENSER, LOW);
  } else if (board.wallet.error()[0]) {
    Serial.println(board.wallet.error());
  }
}
