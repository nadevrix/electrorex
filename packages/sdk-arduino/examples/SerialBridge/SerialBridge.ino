// Electrorex - SerialBridge: a wallet for a board without Wi-Fi, connected by USB to a
// computer or Raspberry Pi.
// Boards: Arduino Uno, Nano, Mega and any other with a serial port.
//
// The board holds no secrets. The bridge running on the computer has the key of your project
// and knows which board this USB port is. See "By USB to a computer" in the Connect
// section of the dashboard. For a board on its own, with a Wi-Fi module, see ArduinoWallet.
// Wiring: button between pin 2 and GND. The on-board LED turns on when the payment arrives.

#include <Electrorex.h>

const int PIN_BUTTON = 2;
const int PIN_LED = 13;

ElectrorexSerial board(Serial);
const char FRIEND[] = "0x000000000000000000000000000000000000dEaD";  // who gets paid: change it

// The answer arrives a moment later: confirmed, or failed with a reason.
void onTxResult(const ElectrorexTxResult& result) {
  digitalWrite(PIN_LED, result.status == ELECTROREX_TX_CONFIRMED ? HIGH : LOW);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
  board.onTxResult(onTxResult);
  board.begin();
}

void loop() {
  board.loop();

  static bool wasPressed = false;
  bool pressed = digitalRead(PIN_BUTTON) == LOW;
  if (pressed && !wasPressed) board.send(FRIEND, "0.0001");
  wasPressed = pressed;
  delay(20);  // debounce
}
