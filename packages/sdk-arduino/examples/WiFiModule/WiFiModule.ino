// Electrorex - WiFiModule: gives internet, and with it a wallet, to an Arduino that has none.
// Upload this to an ESP8266 (NodeMCU, Wemos D1 mini) or an ESP32. The Arduino it is wired to
// runs the ArduinoWallet example. This module only carries what the Arduino says.
//
// Wiring (module - Arduino Uno):
//   5V (or VIN)  - 5V
//   GND          - GND
//   TX_PIN       - pin 2
//   RX_PIN       - pin 3, through a divider: 1k from pin 3 to RX_PIN, 2k from RX_PIN to GND.
//                  The Uno speaks at 5 V and this module takes 3.3 V: without it, it can burn.
//
// SPDX-License-Identifier: MIT
#include <Electrorex.h>
#if defined(ESP32)
#include <WiFi.h>
const int RX_PIN = 16;
const int TX_PIN = 17;
HardwareSerial& cable = Serial1;
#else
#include <ESP8266WiFi.h>
#include <SoftwareSerial.h>
const int RX_PIN = D5;
const int TX_PIN = D6;
SoftwareSerial cable;
#endif

ElectrorexDevice module("https://your-gateway.example.com", "you/my-project/my-arduino", "sec_live_...");

void setup() {
  Serial.begin(115200);  // open the Serial Monitor to see if it connects
#if defined(ESP32)
  cable.setRxBufferSize(1024);
  cable.begin(9600, SERIAL_8N1, RX_PIN, TX_PIN);
#else
  cable.begin(9600, SWSERIAL_8N1, RX_PIN, TX_PIN, false, 1024);
#endif
  WiFi.begin("YOUR_WIFI", "YOUR_WIFI_PASSWORD");
  module.giveInternetTo(cable);
  module.begin();
}

void loop() {
  module.loop();
}
