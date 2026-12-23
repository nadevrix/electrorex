import type { ActivityText } from "@/lib/format";

/**
 * Every picture of a thing, and its size. One idea always has the same picture, on the home page and in
 * the dashboard. New ones are drawn with tools/art, so they share light, angle and materials.
 */
export const THINGS = {
  wallet: [560, 478],
  esp32: [560, 304],
  esp8266: [560, 341],
  arduino: [560, 308],
  raspberry: [560, 298],
  tray: [560, 354],
  blocks: [560, 282],
  coin: [558, 560],
  battery: [416, 560],
  ticket: [560, 441],
  letter: [551, 560],
  cash: [560, 312],
  key: [560, 526],
  shop: [438, 560],
  coinbox: [512, 560],
  charger: [407, 560],
  barrier: [475, 560],
  sensor: [313, 560],
  dino: [560, 338],
  meter: [560, 430],
  padlock: [441, 560],
  usb: [560, 312],
  bell: [560, 508],
  power: [466, 560],
  server: [472, 560],
  contract: [560, 543],
} as const;
export type ThingName = keyof typeof THINGS;

/** The ones that also move: how many frames, how long one round lasts, and which moment the still picture is. */
export const SHEETS = {
  meter: { frames: 36, seconds: 3, rest: 0.6 },
  padlock: { frames: 36, seconds: 3, rest: 0 },
  power: { frames: 36, seconds: 3, rest: 0 },
  key: { frames: 36, seconds: 3, rest: 0 },
  coin: { frames: 36, seconds: 2.4, rest: 0 },
  bell: { frames: 36, seconds: 2.4, rest: 0 },
  charger: { frames: 36, seconds: 3, rest: 0.1 },
  barrier: { frames: 36, seconds: 3, rest: 0.45 },
  coinbox: { frames: 36, seconds: 3, rest: 0.34 },
  sensor: { frames: 24, seconds: 1.5, rest: 0 },
  dino: { frames: 24, seconds: 1, rest: 0.2 },
} as const satisfies Partial<Record<ThingName, { frames: number; seconds: number; rest: number }>>;
export type LiveName = keyof typeof SHEETS;
export const isLive = (name: ThingName): name is LiveName => name in SHEETS;

const BOARDS: Record<string, ThingName> = {
  ESP32: "esp32",
  ESP8266: "esp8266",
  ARDUINO: "arduino",
  RASPBERRY_PI: "raspberry",
  LINUX: "raspberry",
  OTHER: "server",
};
export const boardThing = (chip: string): ThingName => BOARDS[chip] ?? "esp32";

export const ACTIVITY_THINGS: Record<ActivityText["icon"], ThingName> = {
  payment: "coin",
  nft: "ticket",
  contract: "contract",
  cash: "cash",
  record: "letter",
};
