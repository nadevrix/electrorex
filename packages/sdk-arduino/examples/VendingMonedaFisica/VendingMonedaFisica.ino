#if defined(ESP32)
#include <WiFi.h>
#define PIN_MONEDERO 14
#define PIN_RELE 12
#else
#include <ESP8266WiFi.h>
#define PIN_MONEDERO D6
#define PIN_RELE D5
#endif
#include <Electrorex.h>

const char* WIFI_SSID = "TU_WIFI";
const char* WIFI_PASS = "TU_PASSWORD";

// Copiado directo desde tu Servidor en Electrorex
const char* GATEWAY_URL = "http://localhost:4000";
const char* DEVICE_ROUTE = "tu_usuario/tu_servidor/sp1";
const char* DEVICE_SECRET = "sec_live_reemplazar";

ElectrorexDevice rex(GATEWAY_URL);
volatile int coinPulses = 0;
unsigned long lastPulseMs = 0;

#if defined(ESP8266)
ICACHE_RAM_ATTR
#else
IRAM_ATTR
#endif
void onCoinPulse() {
  coinPulses++;
  lastPulseMs = millis();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_MONEDERO, INPUT_PULLUP);
  pinMode(PIN_RELE, OUTPUT);
  digitalWrite(PIN_RELE, LOW);
  attachInterrupt(digitalPinToInterrupt(PIN_MONEDERO), onCoinPulse, FALLING);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print(".");
  }
  Serial.println("\nWiFi conectado!");

  rex.begin(DEVICE_ROUTE, DEVICE_SECRET);

  // Recibe comandos cuando alguien pague en SOL o se envíe una orden al relé
  rex.onCommand([](const RexCommand& cmd) {
    digitalWrite(PIN_RELE, HIGH);
    delay(500);
    digitalWrite(PIN_RELE, LOW);
    rex.ack(cmd.id, "OK");
  });
}

void loop() {
  rex.loop();

  if (coinPulses > 0 && (millis() - lastPulseMs > 800)) {
    noInterrupts();
    int pulses = coinPulses;
    coinPulses = 0;
    interrupts();

    // Ejemplo libre: CocaCola a 2 Bs registrado en Solana bajo la Public Key de tu Servidor
    String payload = "{\"metodo\":\"MONEDA_FISICA\",\"pulsos\":" + String(pulses) + "}";
    RexResult res = rex.recordSale("CocaCola", "2", "Bs", payload);
    if (res.status == RexStatus::TX_CONFIRMED) {
      Serial.println("Firma RPC OK: " + res.txHash);
    } else {
      Serial.println("Error: " + res.errorMessage);
    }
  }
}
