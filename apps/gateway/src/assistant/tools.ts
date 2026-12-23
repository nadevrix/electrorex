import { DRIVES, MACHINE_BOARDS, PART_KINDS } from "../machine/parts.js";

const text = (description: string) => ({ type: "string", description });
const tool = (name: string, description: string, properties: object, required: string[]) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
/** A proposal and its explanation in one answer: asking again only for the words costs twice and takes twice as long. */
const SAY = text("What the person reads next to the card, in their language: at most 3 short sentences with what will happen if they approve it, and which guesses you made. Nothing has happened yet");
const proposes = (name: string, description: string, properties: object, required: string[]) => tool(name, description, { ...properties, say: SAY }, [...required, "say"]);
const BOARD = text("Name of one of the person's boards, from the list");

/** What the assistant can do. Everything except look_at_board only prepares a proposal that the person approves. */
export const TOOLS = [
  proposes(
    "build_machine",
    "Designs a machine or changes one: its parts and what it does. The app works out the pins, the wires and the program, and shows it moving. Always send the whole machine, also to change a detail.",
    {
      board_name: text("Only when the person named an existing board, or is changing the machine of one. It replaces what that board does. For something new, leave it out: a new board is created"),
      title: text("Short name of the machine, such as Soda machine"),
      board: { type: "string", enum: [...MACHINE_BOARDS], description: "ESP32 unless the person has another" },
      parts: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: text("Short id, such as dispenser"),
            kind: { type: "string", enum: PART_KINDS },
            label: text("What people call it, in their language"),
            drives: { type: "string", enum: [...DRIVES, "fan"], description: "Only for relay and servo: what it moves. feeder: serves food to a dinosaur, a pet or cattle, never dispenser for that. dispenser: hands over a product. motor: anything else that spins" },
          },
          required: ["id", "kind", "label"],
        },
      },
      rules: {
        type: "array",
        items: {
          type: "object",
          properties: {
            when: {
              type: "object",
              properties: {
                event: {
                  type: "string",
                  enum: ["paid", "pressed", "above", "below", "every", "order"],
                  description: "paid: money reaches the wallet (amount, token). pressed: a button, coin slot, motion or door sensor (part). above/below: a sensor with a number (part, value). every: minutes. order: sent from the dashboard (name)",
                },
                amount: text("paid: price in text, such as 0.001"),
                token: text("paid: leave out for ETH, or a symbol such as USDC"),
                part: text("id of the part"),
                value: { type: "number" },
                minutes: { type: "number" },
                name: text("order: a word such as OPEN"),
              },
              required: ["event"],
            },
            then: {
              type: "array",
              description: "Done in order: each step starts when the one before has ended. To have two things on at the same time, mark the first turn_on with together",
              items: {
                type: "object",
                properties: {
                  do: { type: "string", enum: ["turn_on", "turn_off", "wait", "pay", "call_contract", "give_nft", "record"] },
                  part: text("turn_on, turn_off: id of the part. record: id of the sensor whose reading is written, if any"),
                  seconds: { type: "number", description: "turn_on: how long, then it turns off alone. wait: how long" },
                  together: { type: "boolean", description: "turn_on: true to start the next turn_on at the same time, such as a light while a door is open" },
                  to: text("pay, give_nft: address of who receives. Empty if the person did not say it"),
                  who: text("pay, call_contract, give_nft: name of who is paid, or of the contract, such as Battery shop"),
                  amount: text("pay: such as 0.001"),
                  token: text("pay: leave out for ETH, or a symbol such as USDC"),
                  contract: text("call_contract: its address. Empty if the person did not say it"),
                  function: text("call_contract: signature, such as buy(uint256)"),
                  args: { type: "array", items: { type: "string" }, description: "call_contract: its arguments" },
                  value: text("call_contract: ETH to pay with the call, such as 0.002"),
                  collection: text("give_nft: address of the NFT contract"),
                  token_id: text("give_nft: number of the item"),
                  what: text("record: a word for what is written on the chain, such as sale"),
                },
                required: ["do"],
              },
            },
          },
          required: ["when", "then"],
        },
      },
    },
    ["title", "board", "parts", "rules"]
  ),
  tool("look_at_board", "Reads one board: its balance, limits, what it does, and its last activity with the reason of each failure. Use it before explaining a problem.", { board_name: BOARD }, ["board_name"]),
  proposes(
    "set_limits",
    "Changes what the wallet of a board may do by itself. Send only what changes.",
    {
      board_name: BOARD,
      daily_eth: text("Most ETH it may spend in 24 hours, such as 0.05. The word none removes the limit"),
      daily_actions: { type: "number", description: "Most payments and calls in a day" },
      only_approved_contracts: { type: "boolean", description: "true: it can only act on the contracts approved by its owner" },
    },
    ["board_name"]
  ),
  proposes("pause_board", "Pauses a board, so its wallet does nothing, or starts it again.", { board_name: BOARD, paused: { type: "boolean" } }, ["board_name", "paused"]),
  proposes("send_order", "Sends an order to a board that is connected, such as OPEN. Its program decides what it does with it.", { board_name: BOARD, order: text("One word in capitals, such as OPEN") }, ["board_name", "order"]),
  proposes(
    "approve_contract",
    "Approves a contract, so that the boards of a project limited to approved contracts can use it.",
    { board_name: BOARD, name: text("Name for the contract"), address: text("Its address"), functions: { type: "array", items: { type: "string" }, description: "Signatures it may call, such as buy(uint256)" } },
    ["board_name", "name", "address", "functions"]
  ),
];
