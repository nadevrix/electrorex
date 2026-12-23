// Electrorex - VendingCoinAcceptor: records each coin sale and opens the dispenser on command.
// Boards: ESP8266 (NodeMCU, Wemos D1 mini), ESP32.
//
// Wiring: coin acceptor pulse output -> PIN_COIN (to GND when a coin passes), relay -> PIN_RELAY.

#if defined(ESP32)
#include <WiFi.h>
const int PIN_COIN = 14;
const int PIN_RELAY = 12;
#else
#include <ESP8266WiFi.h>
const int PIN_COIN = 12;   // D6
const int PIN_RELAY = 14;  // D5
#endif
#include <Electrorex.h>

const char* WIFI_SSID = "your-wifi-name";
const char* WIFI_PASS = "your-wifi-password";

ElectrorexDevice rex("https://your-gateway.example.com", "username/server/device", "sec_live_...");

const int32_t CENTS_PER_PULSE = 100;       // 1 pulse = 1.00
const char* CURRENCY = "BOB";
const unsigned long PULSE_GAP_MS = 800;    // silence that marks the end of a coin

volatile int coinPulses = 0;
volatile unsigned long lastPulseMs = 0;

// A sale that could not be sent yet. The event id is reused, so a retry never counts twice.
char pendingId[65] = "";
int pendingPulses = 0;
unsigned long lastAttemptMs = 0;

void IRAM_ATTR onCoinPulse() {
  coinPulses++;
  lastPulseMs = millis();
}

void onCommand(const ElectrorexCommand& cmd) {
  if (strcmp(cmd.action, "DISPENSE") != 0) {
    rex.ack(cmd, false, "{\"error\":\"unknown action\"}");
    return;
  }
  digitalWrite(PIN_RELAY, HIGH);
  delay(500);
  digitalWrite(PIN_RELAY, LOW);
  rex.ack(cmd, true);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_COIN, INPUT_PULLUP);
  pinMode(PIN_RELAY, OUTPUT);
  digitalWrite(PIN_RELAY, LOW);
  attachInterrupt(digitalPinToInterrupt(PIN_COIN), onCoinPulse, FALLING);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  rex.onCommand(onCommand);
  rex.begin();
}

void loop() {
  rex.loop();

  if (pendingPulses == 0 && coinPulses > 0 && millis() - lastPulseMs > PULSE_GAP_MS) {
    noInterrupts();
    pendingPulses = coinPulses;
    coinPulses = 0;
    interrupts();
    rex.nextEventId(pendingId, sizeof(pendingId));
    lastAttemptMs = 0;
  }

  if (pendingPulses > 0 && (lastAttemptMs == 0 || millis() - lastAttemptMs > 5000)) {
    lastAttemptMs = millis();
    char amount[16];
    char data[32];
    electrorex::formatCents(pendingPulses * CENTS_PER_PULSE, amount, sizeof(amount));
    snprintf(data, sizeof(data), "{\"pulses\":%d}", pendingPulses);
    ElectrorexResult r = rex.recordEvent("slot-1", amount, CURRENCY, data, ELECTROREX_KIND_CASH_SALE, pendingId);
    if (r.ok) {
      Serial.println("Sale recorded");
      pendingPulses = 0;
    } else {
      Serial.print("Will retry: ");
      Serial.println(r.error);
    }
  }
}
