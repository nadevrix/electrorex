#include <Electrorex.h>

// Modo puente USB-Serial hacia Raspberry Pi o Servidor Linux
const char* DEVICE_ROUTE = "tu_usuario/tu_servidor/sp1";
const char* DEVICE_SECRET = "sec_live_reemplazar";

#if defined(ESP32)
const int PIN_BOTON = 14;
const int PIN_ACTUADOR = 12;
#else
const int PIN_BOTON = D6;
const int PIN_ACTUADOR = D5;
#endif

ElectrorexDevice rex;
bool lastPressed = false;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOTON, INPUT_PULLUP);
  pinMode(PIN_ACTUADOR, OUTPUT);
  digitalWrite(PIN_ACTUADOR, LOW);

  rex.beginSerial(Serial, DEVICE_ROUTE, DEVICE_SECRET);

  rex.onCommand([](const RexCommand& cmd) {
    digitalWrite(PIN_ACTUADOR, HIGH);
    delay(500);
    digitalWrite(PIN_ACTUADOR, LOW);
    rex.ack(cmd.id, "OK");
  });
}

void loop() {
  rex.loop();

  bool pressed = (digitalRead(PIN_BOTON) == LOW);
  if (pressed && !lastPressed) {
    rex.recordSale("CocaCola", "2", "Bs", "{\"via\":\"USB_BRIDGE\"}");
    delay(300);
  }
  lastPressed = pressed;
}
