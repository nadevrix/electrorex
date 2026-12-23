import type { MachineBoard } from "../src/machine/parts.js";

const SHOP = "0x40f78b3f78c7e0060f7b0dcbee954080036a40a6";

/** Machines that together use every part, every event and every step on every board. */
export function sampleMachines(board: MachineBoard) {
  const analog = board !== "RASPBERRY_PI";
  const many = board === "ESP32" || board === "ARDUINO";
  return [
    {
      title: "Soda machine",
      board,
      parts: [
        { id: "dispenser", kind: "relay", label: "Dispenser", drives: "dispenser" },
        { id: "thanks", kind: "buzzer", label: "Thank you beep" },
        ...(board === "ARDUINO" ? [] : [{ id: "coins", kind: "coin_slot", label: "Coin slot" }]),
      ],
      rules: [
        { when: { event: "paid", amount: "0.001" }, then: [{ do: "turn_on", part: "dispenser", seconds: 2 }, { do: "turn_on", part: "thanks", seconds: 0.3 }, { do: "record", what: "soda sold" }] },
        ...(board === "ARDUINO" ? [] : [{ when: { event: "pressed", part: "coins" }, then: [{ do: "turn_on", part: "dispenser", seconds: 2 }] }]),
      ],
    },
    {
      title: "Door that opens with USDC",
      board,
      parts: [
        { id: "door lock", kind: "servo", label: 'Lock of the "main" door', drives: "lock" },
        { id: "exit", kind: "button", label: "Exit button" },
        { id: "alarm", kind: "light", label: "Red light" },
        { id: "opened", kind: "door_sensor", label: "Door" },
      ],
      rules: [
        { when: { event: "paid", amount: "1.50", token: "USDC" }, then: [{ do: "turn_on", part: "door_lock", seconds: 5 }] },
        { when: { event: "pressed", part: "exit" }, then: [{ do: "turn_on", part: "door_lock", seconds: 5 }] },
        { when: { event: "pressed", part: "opened" }, then: [{ do: "turn_on", part: "alarm" }, { do: "wait", seconds: 3 }, { do: "turn_off", part: "alarm" }] },
        { when: { event: "order", name: "open" }, then: [{ do: "turn_on", part: "door_lock", seconds: 5 }] },
      ],
    },
    {
      title: "Robot that buys its own battery",
      board,
      parts: [
        { id: "start", kind: "motion", label: "Movement" },
        { id: "far", kind: "distance", label: "Distance" },
        { id: "plug", kind: "relay", label: "Charger", drives: "charger" },
      ],
      rules: [
        { when: { event: "pressed", part: "start" }, then: [{ do: "pay", to: SHOP, who: "The shop", amount: "0.0001" }, { do: "turn_on", part: "plug", seconds: 60 }] },
        { when: { event: "below", part: "far", value: 10 }, then: [{ do: "call_contract", contract: SHOP, who: "The shop", function: "buy(uint256)", args: ["7"], value: "0.0001" }, { do: "record", what: "distance", part: "far" }] },
        { when: { event: "every", minutes: 60 }, then: [{ do: "give_nft", collection: SHOP, who: "Tickets", token_id: "42", to: "" }, { do: "pay", to: "", who: "Juan's café", amount: "2", token: "USDC" }] },
      ],
    },
    ...(analog
      ? [
          {
            title: "Garden",
            board,
            parts: [
              { id: "soil", kind: "moisture", label: "Soil" },
              ...(many ? [{ id: "air", kind: "temperature", label: "Air" }, { id: "sun", kind: "brightness", label: "Sun" }] : []),
              { id: "pump", kind: "relay", label: "Water pump", drives: "pump" },
            ],
            rules: [
              { when: { event: "below", part: "soil", value: 30 }, then: [{ do: "turn_on", part: "pump", seconds: 5 }, { do: "record", what: "watered", part: "soil" }] },
              ...(many
                ? [
                    { when: { event: "above", part: "air", value: 35 }, then: [{ do: "turn_on", part: "pump", seconds: 2 }] },
                    { when: { event: "below", part: "sun", value: 10 }, then: [{ do: "turn_off", part: "pump" }] },
                  ]
                : []),
            ],
          },
        ]
      : []),
  ];
}
