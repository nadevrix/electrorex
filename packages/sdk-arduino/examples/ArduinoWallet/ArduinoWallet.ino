// Electrorex - ArduinoWallet: an Arduino that sells. It waits until its wallet is paid, and
// then it delivers. It gets internet from a module running the WiFiModule example.
// Boards: Arduino Uno, Nano, Mega and any other with a serial port.
// Wiring: see WiFiModule. SPDX-License-Identifier: MIT
#include <Electrorex.h>
#if defined(HAVE_HWSERIAL1)  // Mega, Leonardo: use the pins RX1 and TX1
#define cable Serial1
#else  // Uno, Nano: pin 2 hears the module, pin 3 talks to it
#include <SoftwareSerial.h>
SoftwareSerial cable(2, 3);
#endif

const char PRICE[] = "0.0005";  // ETH
const int PIN_DISPENSER = 13;   // the LED of the board, until you connect something

ElectrorexSerial board(cable);

void setup() {
  Serial.begin(115200);
  cable.begin(9600);
  pinMode(PIN_DISPENSER, OUTPUT);
  board.begin();

  while (!board.address()[0]) Serial.println(board.error());  // the module may still be connecting
  Serial.print(F("My wallet: "));
  Serial.println(board.address());
  Serial.print(F("Balance: "));
  Serial.println(board.balance());
}

void loop() {
  board.loop();

  // Asks for a few seconds and goes on. A payment that arrives in between still counts.
  if (board.waitForPayment(PRICE, nullptr, 5000)) {
    Serial.println(F("Paid, here it goes"));
    digitalWrite(PIN_DISPENSER, HIGH);
    delay(500);
    digitalWrite(PIN_DISPENSER, LOW);
  } else if (board.error()[0]) {
    Serial.println(board.error());
  }
}
