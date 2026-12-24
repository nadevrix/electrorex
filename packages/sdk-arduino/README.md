# Electrorex for Arduino

The wallet of a board, as an Arduino library. The board says what it wants to do; Electrorex keeps the key, signs, pays the network fee and sends it to Arbitrum.

```cpp
#include <WiFi.h>
#include <Electrorex.h>

ElectrorexDevice board("https://electrorex.pages.dev", "alice/kiosks/entrance", "sec_live_...");

void setup() {
  WiFi.begin("wifi", "password");
  board.begin();

  auto payment = board.wallet.send("0xShop...", "0.01");   // 0.01 ETH, not wei
  if (board.wallet.wait(payment)) dispense();
}

void loop() { board.loop(); }
```

The dashboard writes this sketch for you, with the route and the secret of your board already in it: add a board and open its **Connect** tab.

## Install

1. Download the library from the dashboard (**Connect → Download the library**), or zip this folder.
2. In the Arduino IDE: **Sketch → Include Library → Add .ZIP Library**.
3. In the Library Manager, also install **ArduinoJson** by Benoit Blanchon and **WebSockets** by Markus Sattler.

## Boards

| Board | How it reaches Electrorex |
| :--- | :--- |
| ESP32, ESP8266 (NodeMCU, Wemos D1 mini) | Its own Wi-Fi |
| Arduino Uno, Nano, Mega and others without Wi-Fi | Through an ESP wired to it (`WiFiModule`), or by USB to a computer (`SerialBridge`) |

## What the wallet can do

| | Call |
| :--- | :--- |
| Its address, always the same | `board.wallet.address()` |
| Its balance | `board.wallet.balance()`, `board.wallet.balance("USDC")` |
| Pay | `board.wallet.send(to, "0.01")`, `board.wallet.send(to, "1.50", "USDC")` |
| Get paid | `board.wallet.waitForPayment("0.01")` |
| Use a contract | `board.wallet.call(store, "buy(uint256)", "[7]", "0.002")` |
| Read a contract, without sending anything | `board.wallet.read(store, "priceOf(uint256) returns (uint256)", "[7]", doc)` |
| Give away an NFT | `board.wallet.sendNft(collection, "42", winner)` |
| Sign a message | `board.wallet.sign("door opened")` |
| Wait until Arbitrum confirms | `board.wallet.wait(action)` |
| Why the last one failed, in words | `board.wallet.error()` |

Amounts are text in whole units. A mistake is answered before anything is sent: `Not enough ETH: the wallet has 0.001 and this needs 0.002`.

The board can also record a reading (`board.recordEvent(...)`) and receive orders from its owner (`board.onCommand(...)`). Every call is in [`src/ElectrorexDevice.h`](./src/ElectrorexDevice.h) and [`src/ElectrorexWallet.h`](./src/ElectrorexWallet.h).

## Examples

| Example | What it shows |
| :--- | :--- |
| `FirstWallet` | The board shows its wallet and pays when you tell it to |
| `BuyFromStore` | Press a button and the board buys with its own money |
| `GetPaid` | A machine that waits until its wallet is paid, then delivers |
| `VendingCoinAcceptor` | Records each coin sale and opens the dispenser on an order |
| `WiFiModule` + `ArduinoWallet` | An ESP gives internet, and a wallet, to an Arduino Uno |
| `SerialBridge` | A wallet for a board without Wi-Fi, over USB |

## How it is protected

The secret of the board (`sec_live_...`) is not the key of the wallet: it only proves who the board is, and every request is signed with it (HMAC-SHA256) and never sent. If it leaks, replace it in the dashboard; the wallet and its money stay the same. The connection is HTTPS, checked against the root certificates in `ElectrorexRootCA.h`. The whole protocol is in [docs/02-hardware-protocol.md](../../docs/02-hardware-protocol.md).

## Tests

The protocol code compiles and runs on a computer, without a board:

```bash
bash test/host/run.sh
```

It has been compiled for ESP32, ESP8266 and Arduino AVR. It has not been run on real hardware yet.

## License

MIT
