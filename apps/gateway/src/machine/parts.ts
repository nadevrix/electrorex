/** What can be joined to a board: how it is wired, and which pins it needs. */

export const MACHINE_BOARDS = ["ESP32", "ESP8266", "ARDUINO", "RASPBERRY_PI"] as const;
export type MachineBoard = (typeof MACHINE_BOARDS)[number];

/** What a relay or a motor moves. It changes the picture, not the wiring. */
export const DRIVES = ["dispenser", "lock", "barrier", "lamp", "pump", "charger", "feeder", "motor"] as const;
export type Drives = (typeof DRIVES)[number];

type Pin = "out" | "in" | "analog";
interface PartType {
  /** What to ask for in a shop. */
  buy: string;
  role: "output" | "event" | "number";
  pins: readonly Pin[];
  /** Name of each wire on the part, and where it goes: a supply, or one of `pins` by position. */
  wires: ReadonlyArray<readonly [string, "5V" | "3V3" | "GND" | number]>;
  /** What a "pressed" event is called for this part. */
  event?: string;
  unit?: string;
  note?: string;
}

export const PARTS = {
  relay: {
    buy: "Relay module, 1 channel, 5 V",
    role: "output",
    pins: ["out"],
    wires: [["VCC", "5V"], ["GND", "GND"], ["IN", 0]],
    note: "The machine goes on the other side of the relay, between COM and NO, with its own power supply.",
  },
  servo: { buy: "Servo motor SG90 or MG996R", role: "output", pins: ["out"], wires: [["Red", "5V"], ["Brown", "GND"], ["Orange", 0]] },
  light: { buy: "LED with a 220 ohm resistor", role: "output", pins: ["out"], wires: [["Long leg, through the resistor", 0], ["Short leg", "GND"]] },
  buzzer: { buy: "Active buzzer", role: "output", pins: ["out"], wires: [["+", 0], ["-", "GND"]] },
  button: { buy: "Push button", role: "event", pins: ["in"], wires: [["One leg", 0], ["The other leg", "GND"]], event: "is pressed" },
  coin_slot: {
    buy: "Coin acceptor with pulse output, such as CH-926",
    role: "event",
    pins: ["in"],
    wires: [["COIN", 0], ["GND", "GND"]],
    event: "takes a coin",
    note: "It needs its own 12 V supply. Join the GND of that supply with the GND of the board. Teach it one pulse for each coin.",
  },
  motion: { buy: "Motion sensor HC-SR501", role: "event", pins: ["in"], wires: [["VCC", "5V"], ["GND", "GND"], ["OUT", 0]], event: "sees someone" },
  door_sensor: { buy: "Magnetic door sensor (reed switch)", role: "event", pins: ["in"], wires: [["One wire", 0], ["The other wire", "GND"]], event: "opens" },
  temperature: { buy: "Temperature sensor TMP36", role: "number", pins: ["analog"], wires: [["Left leg", "3V3"], ["Right leg", "GND"], ["Middle leg", 0]], unit: "C" },
  moisture: {
    buy: "Capacitive soil moisture sensor",
    role: "number",
    pins: ["analog"],
    wires: [["VCC", "3V3"], ["GND", "GND"], ["AOUT", 0]],
    unit: "%",
    note: "Each sensor is a little different: if it reads wrong, change the two numbers of its line in the program.",
  },
  brightness: {
    buy: "Light sensor (LDR) with a 10k resistor",
    role: "number",
    pins: ["analog"],
    wires: [["One leg of the LDR", "3V3"], ["The other leg of the LDR", 0], ["The resistor, from that same leg", "GND"]],
    unit: "%",
  },
  distance: { buy: "Distance sensor HC-SR04P, the one that works at 3.3 V", role: "number", pins: ["out", "in"], wires: [["VCC", "3V3"], ["GND", "GND"], ["TRIG", 0], ["ECHO", 1]], unit: "cm" },
} as const satisfies Record<string, PartType>;

export type PartKind = keyof typeof PARTS;
export const PART_KINDS = Object.keys(PARTS) as PartKind[];
export const partType = (kind: PartKind): PartType => PARTS[kind];

interface BoardPins {
  name: string;
  /** How the program names each pin. */
  digital: readonly string[];
  analog: readonly string[];
  /** How the board itself labels them. */
  label: (pin: string) => string;
  supply: Record<"5V" | "3V3" | "GND", string>;
}

/** Only pins that are free and that do nothing strange while the board starts. */
export const BOARD_PINS: Record<MachineBoard, BoardPins> = {
  ESP32: {
    name: "ESP32",
    digital: ["26", "27", "25", "33", "32", "13", "14", "4"],
    analog: ["34", "35", "36", "39"],
    label: (p) => `GPIO ${p}`,
    supply: { "5V": "VIN (5V)", "3V3": "3V3", GND: "GND" },
  },
  ESP8266: {
    name: "ESP8266",
    digital: ["D1", "D2", "D5", "D6", "D7"],
    analog: ["A0"],
    label: (p) => p,
    supply: { "5V": "VIN (5V)", "3V3": "3V3", GND: "GND" },
  },
  ARDUINO: {
    // 2 and 3 belong to the cable of the Wi-Fi module.
    name: "Arduino",
    digital: ["4", "5", "6", "7", "8", "9", "10", "11"],
    analog: ["A0", "A1", "A2", "A3"],
    label: (p) => (p.startsWith("A") ? p : `Pin ${p}`),
    supply: { "5V": "5V", "3V3": "3.3V", GND: "GND" },
  },
  RASPBERRY_PI: {
    name: "Raspberry Pi",
    digital: ["17", "27", "22", "23", "24", "25", "5", "6"],
    analog: [],
    label: (p) => `GPIO ${p} (pin ${{ 17: 11, 27: 13, 22: 15, 23: 16, 24: 18, 25: 22, 5: 29, 6: 31 }[Number(p)]})`,
    supply: { "5V": "5V (pin 2)", "3V3": "3V3 (pin 1)", GND: "GND (pin 6)" },
  },
};
