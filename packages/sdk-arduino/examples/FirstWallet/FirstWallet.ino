// Electrorex - FirstWallet: your board shows its wallet and pays when you tell it to.
// Boards: ESP8266, ESP32.
//
// 1. Add a board in the dashboard and copy its route and secret below.
// 2. Fill in your Wi-Fi, upload, and open the Serial Monitor at 115200 baud.
// 3. Load the wallet with a little test ETH, then type "pay" in the Serial Monitor.

#if defined(ESP32)
#include <WiFi.h>
#else
#include <ESP8266WiFi.h>
#endif
#include <Electrorex.h>

const char* WIFI_SSID = "your-wifi-name";
const char* WIFI_PASS = "your-wifi-password";

ElectrorexDevice board("https://your-gateway.example.com",  // gateway
                       "username/project/board",            // route of this board
                       "sec_live_...");                     // secret of this board

const char* FRIEND = "0x000000000000000000000000000000000000dEaD";  // who gets paid: change it

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  board.begin();

  Serial.print("My wallet: ");
  Serial.println(board.wallet.address());
  Serial.print("Balance:   ");
  Serial.print(board.wallet.balance());
  Serial.println(" ETH");
}

void loop() {
  board.loop();  // keeps the connection alive, call it always

  if (Serial.available() && Serial.readStringUntil('\n').startsWith("pay")) {
    ElectrorexResult payment = board.wallet.send(FRIEND, "0.0001");
    if (board.wallet.wait(payment)) {
      Serial.println("Paid. See it in the dashboard.");
    } else {
      Serial.println(board.wallet.error());  // the reason, in words
    }
  }
}
