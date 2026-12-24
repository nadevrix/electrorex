// Code and steps shown for each kind of board. Keep in step with packages/sdk-*.

import type { ThingName } from "@/lib/art";
import { translate, type Translate } from "@/lib/i18n";

export type BoardKind = "ESP32" | "ESP8266" | "ARDUINO" | "RASPBERRY_PI" | "OTHER";

export const BOARD_KINDS: Array<{ id: BoardKind; name: string; note: string }> = [
  { id: "ESP32", name: "ESP32", note: "Connects over Wi-Fi" },
  { id: "ESP8266", name: "ESP8266", note: "NodeMCU, Wemos D1 mini. Wi-Fi" },
  { id: "ARDUINO", name: "Arduino", note: "Uno, Nano, Mega. With a Wi-Fi module, or over USB" },
  { id: "RASPBERRY_PI", name: "Raspberry Pi", note: "Or any Linux computer. Python" },
  { id: "OTHER", name: "Any other device or server", note: "Anything that can send a web request, in any language" },
];

export const toBoardKind = (chip: string): BoardKind =>
  BOARD_KINDS.find((k) => k.id === chip)?.id ?? (chip === "LINUX" ? "RASPBERRY_PI" : "OTHER");

/** An Arduino has no internet of its own. This is who lends it. */
export type ArduinoWay = "module" | "usb";
export const ARDUINO_WAYS: Array<{ id: ArduinoWay; name: string; note: string }> = [
  { id: "module", name: "With a Wi-Fi module", note: "An ESP8266 or ESP32, wired to it. No computer." },
  { id: "usb", name: "Over USB to a computer", note: "A PC or a Raspberry Pi that stays on. No extra parts." },
];

export interface Credentials {
  gatewayUrl: string;
  route: string;
  secret: string;
  /** Key of the whole project, only for boards behind a USB bridge. */
  projectKey: string;
  /** They belong to no board: the page only shows how it is done. */
  sample?: boolean;
}

export interface GuideStep {
  title: string;
  body: string;
  link?: { href: string; label: string };
  code?: string;
  /** File name shown over the code. */
  file?: string;
  /** Values in the code the person has to change. */
  replace?: string[];
  /** What to join with what. The first row is the heading. */
  wires?: Array<[string, string]>;
}

function wifiSketch(kind: BoardKind, c: Credentials): string {
  return `#include <${kind === "ESP32" ? "WiFi" : "ESP8266WiFi"}.h>
#include <Electrorex.h>

ElectrorexDevice board("${c.gatewayUrl}",
                       "${c.route}",
                       "${c.secret}");

void setup() {
  Serial.begin(115200);
  WiFi.begin("YOUR_WIFI", "YOUR_WIFI_PASSWORD");
  board.begin();

  Serial.println(board.wallet.address());
  Serial.println(board.wallet.balance());
  Serial.println(board.wallet.error());  // empty when all is well
}

void loop() {
  board.loop();
}
`;
}

const arduinoLibrary = (t: Translate): GuideStep => ({
  title: t("Install the library"),
  body: t("Download it, then in the Arduino IDE open Sketch, Include Library, Add .ZIP Library. In the Library Manager, also install ArduinoJson by Benoit Blanchon and WebSockets by Markus Sattler."),
  link: { href: "/v1/sdk/arduino.zip", label: t("Download the library") },
});

const moduleSketch = (c: Credentials) => `#include <Electrorex.h>
#if defined(ESP32)
#include <WiFi.h>
HardwareSerial& cable = Serial1;
#else
#include <ESP8266WiFi.h>
#include <SoftwareSerial.h>
SoftwareSerial cable;
#endif

ElectrorexDevice module("${c.gatewayUrl}",
                        "${c.route}",
                        "${c.secret}");

void setup() {
  Serial.begin(115200);
#if defined(ESP32)
  cable.setRxBufferSize(1024);
  cable.begin(9600, SERIAL_8N1, 16, 17);
#else
  cable.begin(9600, SWSERIAL_8N1, D5, D6, false, 1024);
#endif
  WiFi.begin("YOUR_WIFI", "YOUR_WIFI_PASSWORD");
  module.giveInternetTo(cable);
  module.begin();
}

void loop() {
  module.loop();
}
`;

const ARDUINO_WITH_MODULE = `#include <Electrorex.h>

#if defined(HAVE_HWSERIAL1)  // Mega, Leonardo: use pins RX1 and TX1
#define cable Serial1
#else                        // Uno, Nano: pin 2 listens, pin 3 talks
#include <SoftwareSerial.h>
SoftwareSerial cable(2, 3);
#endif

ElectrorexSerial board(cable);

void setup() {
  Serial.begin(115200);
  cable.begin(9600);
  board.begin();

  while (!board.address()[0]) Serial.println(board.error());
  Serial.println(board.address());
  Serial.println(board.balance());
}

void loop() {
  board.loop();
}
`;

const signedRequest = (c: Credentials) => `import { createHmac } from "node:crypto";

const SERVER = "${c.gatewayUrl}";
const ROUTE = "${c.route}";
const SECRET = "${c.secret}";

async function ask(method, path, data) {
  const body = data ? JSON.stringify(data) : "";
  const time = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", SECRET)
    .update([time, method, path, ROUTE, body].join("."))
    .digest("hex");

  const response = await fetch(SERVER + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Electrorex-Route": ROUTE,
      "X-Electrorex-Timestamp": String(time),
      "X-Electrorex-Signature": signature,
    },
    body: body || undefined,
  });
  return response.json();
}

console.log(await ask("GET", "/v1/hw/wallet"));
`;

/** The steps for a kind of board, in the language of `t`. The code itself is the same in every language. */
export function connectSteps(kind: BoardKind, c: Credentials, way: ArduinoWay = "module", t: Translate = translate): GuideStep[] {
  const whose = c.sample ? t("This is an example: use your own board's route and secret, which are in its Connect tab.") : t("It already has this board's route and secret.");
  const ids = c.sample ? [c.route, c.secret] : [];
  if (kind === "ESP32" || kind === "ESP8266") {
    return [
      arduinoLibrary(t),
      {
        title: t("Upload this sketch"),
        body: `${whose} ${t("Fill in your Wi-Fi name and password, then upload it. The Serial Monitor (115200 baud) shows the wallet and its balance, or what went wrong.")}`,
        file: "board.ino",
        code: wifiSketch(kind, c),
        replace: [...ids, "YOUR_WIFI", "YOUR_WIFI_PASSWORD"],
      },
    ];
  }
  if (kind === "OTHER") {
    return [
      {
        title: t("Try it now"),
        body: t("Paste this into a terminal. The answer has the wallet's address and balance. That is all there is to it: your device sends a message and gets an answer."),
        file: "Terminal",
        code: `curl ${c.gatewayUrl}/v1/hw/wallet \\
  -H "X-Electrorex-Route: ${c.route}" \\
  -H "X-Electrorex-Secret: ${c.secret}"
`,
      },
      {
        title: t("Sign the messages in your code"),
        body: t("That test sends the secret itself. A real device keeps it and sends a signature: the HMAC-SHA256 of the time, the method, the path, the route and the body, joined by dots. Almost every language can do it. Here is the whole thing in JavaScript, for Node.js 18 or newer. A device without a clock can call GET /v1/hw/time."),
        file: "board.mjs",
        code: signedRequest(c),
      },
      {
        title: t("One server for many machines?"),
        body: t("Add each machine here as a board, so each one has its own wallet, limits and history. Your server speaks for all of them, using the route and secret of whichever one is acting."),
      },
    ];
  }
  if (kind === "ARDUINO" && way === "module") {
    return [
      arduinoLibrary(t),
      {
        title: t("Upload this to the Wi-Fi module"),
        body: t("Its only job is to give the Arduino internet. Any ESP8266 (NodeMCU, Wemos D1 mini) or ESP32 works. Fill in your Wi-Fi name and password."),
        file: "module.ino",
        code: moduleSketch(c),
        replace: [...ids, "YOUR_WIFI", "YOUR_WIFI_PASSWORD"],
      },
      {
        title: t("Upload this to the Arduino"),
        body: t("This is where your own code goes. The Serial Monitor (115200 baud) shows the wallet and its balance, or what went wrong."),
        file: "board.ino",
        code: ARDUINO_WITH_MODULE,
      },
      {
        title: t("Wire them together"),
        body: t("The Arduino works at 5 V and the module at 3.3 V, so the last wire needs two resistors: 1k between pin 3 and the module, and 2k from there to GND. Without them the module can burn out. If each one has its own USB cable, skip the 5V wire."),
        wires: [
          [t("Wi-Fi module"), t("Arduino Uno or Nano")],
          ["GND", "GND"],
          [t("VIN or 5V"), "5V"],
          [t("D6 (17 on an ESP32)"), t("Pin 2")],
          [t("D5 (16 on an ESP32)"), t("Pin 3, through the resistors")],
        ],
      },
    ];
  }
  if (kind === "ARDUINO") {
    const [user, project] = c.route.split("/");
    return [
      arduinoLibrary(t),
      {
        title: t("Upload this sketch"),
        body: t("This board has no internet, so it holds no secrets: the computer it is plugged into speaks for it."),
        file: "board.ino",
        code: `#include <Electrorex.h>

ElectrorexSerial board(Serial);

void setup() {
  Serial.begin(115200);
  board.begin();
}

void loop() {
  board.loop();
}
`,
      },
      {
        title: t("Start the bridge on that computer"),
        body: t("It needs Node.js 18 or newer. Unzip the download, open a terminal in its bridge-node folder and run this. Change the port to the one your board uses, such as COM3 on Windows."),
        link: { href: "/v1/sdk/linux-node.zip", label: t("Download the bridge") },
        file: "Terminal",
        code: `npm install
npm start -- \\
  --gateway ${c.gatewayUrl.replace(/^http/, "ws")}/v1/connect \\
  --server ${user}/${project} \\
  --key ${c.projectKey} \\
  --port /dev/ttyUSB0=${c.route}
`,
        replace: ["/dev/ttyUSB0"],
      },
    ];
  }
  return [
    {
      title: t("Get the Python library"),
      body: t("It is one file and needs nothing else. Unzip the download and work in that folder."),
      link: { href: "/v1/sdk/raspberry-python.zip", label: t("Download the library") },
    },
    {
      title: t("Run this script"),
      body: `${whose} ${t("Save it next to electrorex.py and run it with python3 board.py.")}`,
      file: "board.py",
      replace: ids,
      code: `from electrorex import ElectrorexDevice

board = ElectrorexDevice("${c.gatewayUrl}",
                         "${c.route}",
                         "${c.secret}")

print(board.wallet.address)
print(board.wallet.balance(), "ETH")
`,
    },
  ];
}

export interface Recipe {
  thing: ThingName;
  title: string;
  body: string;
  code: Record<"wifi" | "cable" | "python" | "http", string>;
}

/**
 * One line for each thing a wallet can do, in the language of the board. Titles and bodies are translated
 * where they are shown. The code is not, except the sentences between the messages of the "http" examples.
 */
export const RECIPES: Recipe[] = [
  {
    thing: "coin",
    title: "Pay someone",
    body: "You need their address: 0x followed by 40 characters. Amounts are text: \"0.01\" is 0.01 ETH.",
    code: {
      wifi: `auto payment = board.wallet.send(shop, "0.0001");
if (board.wallet.wait(payment)) Serial.println("Paid");
else Serial.println(board.wallet.error());`,
      cable: `auto payment = board.send(shop, "0.0001");
if (board.wait(payment)) digitalWrite(PIN_LIGHT, HIGH);`,
      python: `payment = board.wallet.send(shop, "0.0001")
board.wallet.wait(payment)`,
      http: `POST /v1/hw/wallet/send
{"to": "0x...", "amount": "0.0001", "event_id": "sale-1"}

Did it arrive? TX_CONFIRMED means yes:
GET /v1/hw/wallet/actions/sale-1

Send it again with the same event_id and it
will not pay twice.`,
    },
  },
  {
    thing: "wallet",
    title: "Get paid",
    body: "Waits until the money reaches this wallet. Then your board hands over what it sells.",
    code: {
      wifi: `if (board.wallet.waitForPayment("0.001")) {
  digitalWrite(PIN_DISPENSER, HIGH);
}`,
      cable: `if (board.waitForPayment("0.001")) {
  digitalWrite(PIN_DISPENSER, HIGH);
}`,
      python: `if board.wallet.wait_for_payment("0.001"):
    open_dispenser()`,
      http: `POST /v1/hw/wallet/incoming
{"amount": "0.001"}

Repeat it every 2 seconds, with the "since" from the
last answer, until "paid" is true:
{"amount": "0.001", "since": "..."}`,
    },
  },
  {
    thing: "cash",
    title: "Pay with a token",
    body: "Use a symbol such as USDC, or any token's address.",
    code: {
      wifi: `board.wallet.send(shop, "1.50", "USDC");`,
      cable: `board.send(shop, "1.50", "USDC");`,
      python: `board.wallet.send(shop, "1.50", token="USDC")`,
      http: `POST /v1/hw/wallet/send
{"to": "0x...", "amount": "1.50", "token": "USDC"}`,
    },
  },
  {
    thing: "battery",
    title: "Buy from a contract",
    body: "Any function of any contract. The value, here 0.002, is the ETH sent with the call.",
    code: {
      wifi: `auto order = board.wallet.call(store,
  "buy(uint256)", "[7]", "0.002");
if (board.wallet.wait(order)) dispense();`,
      cable: `auto order = board.call(store,
  "buy(uint256)", "[7]", "0.002");
if (board.wait(order)) dispense();`,
      python: `order = board.wallet.call(store,
  "buy(uint256)", [7], value="0.002")
board.wallet.wait(order)`,
      http: `POST /v1/hw/wallet/call
{"contract": "0x...", "function": "buy(uint256)",
 "args": ["7"], "value": "0.002"}`,
    },
  },
  {
    thing: "contract",
    title: "Read a contract",
    body: "Free: it sends nothing. Say what the function returns.",
    code: {
      wifi: `JsonDocument price;
board.wallet.read(store,
  "priceOf(uint256) returns (uint256)", "[7]", price);
Serial.println(price["result"].as<const char*>());`,
      cable: `const char* price = board.read(store,
  "priceOf(uint256) returns (uint256)", "[7]");`,
      python: `price = board.wallet.read(store,
  "priceOf(uint256) returns (uint256)", [7])`,
      http: `POST /v1/hw/wallet/read
{"contract": "0x...", "args": ["7"],
 "function": "priceOf(uint256) returns (uint256)"}`,
    },
  },
  {
    thing: "ticket",
    title: "Give away an NFT",
    body: "The collection, the item number and who receives it.",
    code: {
      wifi: `board.wallet.sendNft(collection, "42", winner);`,
      cable: `board.sendNft(collection, "42", winner);`,
      python: `board.wallet.send_nft(collection, 42, winner)`,
      http: `POST /v1/hw/wallet/send-nft
{"contract": "0x...", "token_id": "42", "to": "0x..."}`,
    },
  },
  {
    thing: "letter",
    title: "Sign a message",
    body: "Anyone can check that it came from this wallet.",
    code: {
      wifi: `const char* signature = board.wallet.sign("door opened");`,
      cable: `const char* signature = board.sign("door opened");`,
      python: `signature = board.wallet.sign("door opened")`,
      http: `POST /v1/hw/wallet/sign
{"message": "door opened"}`,
    },
  },
  {
    thing: "bell",
    title: "Follow orders",
    body: "What you send from its Orders tab, or from your own server, arrives here.",
    code: {
      wifi: `void onCommand(const ElectrorexCommand& cmd) {
  bool ok = strcmp(cmd.action, "OPEN") == 0;
  if (ok) digitalWrite(PIN_DOOR, HIGH);
  board.ack(cmd, ok);
}
// in setup(), before begin():
board.onCommand(onCommand);`,
      cable: `void onCommand(const ElectrorexCommand& cmd) {
  bool ok = strcmp(cmd.action, "OPEN") == 0;
  if (ok) digitalWrite(PIN_DOOR, HIGH);
  board.ack(cmd, ok);
}
// in setup():
board.onCommand(onCommand);`,
      python: `command = board.poll_command()
if command and command["action"] == "OPEN":
    open_door()
    board.ack(command["id"], "OK")`,
      http: `GET /v1/hw/commands/poll

Ask every few seconds. When there is an order, do it
and say how it went:
POST /v1/hw/ack
{"id": "cmd_...", "status": "OK"}`,
    },
  },
];

/** Which of the languages of a recipe a board speaks, and how it is called on screen. */
export function recipeLanguage(kind: BoardKind): { id: keyof Recipe["code"]; name: string } {
  if (kind === "OTHER") return { id: "http", name: "Message" };
  if (kind === "RASPBERRY_PI") return { id: "python", name: "Python" };
  return { id: kind === "ARDUINO" ? "cable" : "wifi", name: "Arduino" };
}
