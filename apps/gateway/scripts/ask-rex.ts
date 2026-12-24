/**
 * Asks the real model a set of things people would write, and checks what it prepares.
 * ANTHROPIC_API_KEY, or AI_URL, AI_MODEL and AI_KEY, choose the model. `ONLY=3,5` runs some of them. Each one spends real quota.
 */
import "../test/env.js";
import { answer, type AssistantMessage, type Proposal } from "../src/assistant/assistant.js";
import { languageOf } from "../src/assistant/language.js";
import { chosenModel } from "../src/assistant/chosen.js";
import type { Ai } from "../src/assistant/model.js";
import { config } from "../src/config/env.js";
import { createTestDb } from "../test/helpers.js";

type MachineProposal = Extract<Proposal, { type: "machine" }>;
interface Case {
  say: string;
  /** Said before, in the same conversation. */
  after?: number;
  open?: string;
  ok: (p: Proposal | null, text: string) => boolean;
}
const machine = (p: Proposal | null): MachineProposal["machine"] | null => (p?.type === "machine" ? p.machine : null);
const has = (p: Proposal | null, ...bits: string[]) => bits.every((b) => JSON.stringify(machine(p) ?? {}).includes(b));
/** A new idea must not replace what one of the boards already does. */
const isNew = (p: Proposal | null) => p?.type === "machine" && p.board === null;
/** Says that it already did what only the person can do. */
const claims = (t: string) => /\b((?<!no )he (enviado|cambiado|subido|actualizado|pausado)|se ha (actualizado|cambiado|enviado)|I('ve| have) (sent|changed|updated))\b/i.test(t);

const CASES: Case[] = [
  { say: "quiero una máquina expendedora de gaseosas que se pague con cripto", ok: (p) => isNew(p) && has(p, '"paid"', '"dispenser"', '"turn_on"') },
  { say: "que además acepte monedas y suene un pito cuando entrega", after: 0, ok: (p) => has(p, '"paid"', '"coin_slot"', '"buzzer"', '"dispenser"') },
  { say: "I want my garden to water itself when the soil is dry and keep a record on the blockchain", ok: (p) => isNew(p) && has(p, '"moisture"', '"below"', '"pump"', '"record"') },
  { say: "un dinosaurio que cuando aprieto un botón compre su comida al contrato 0x40f78b3f78c7e0060f7b0dcbee954080036a40a6 con buy(uint256) del producto 1 pagando 0.0005 y después le sirva", ok: (p) => has(p, '"button"', '"call_contract"', "0x40f78b3f78c7e0060f7b0dcbee954080036a40a6", '"feeder"', '"0.0005"') },
  { say: "Parking barrier. 1.5 USDC opens it for 8 seconds. I use an ESP8266", ok: (p) => has(p, '"ESP8266"', '"USDC"', '"1.5', '"barrier"', '"seconds":8') },
  { say: "por qué falló el último pago del kiosko?", ok: (p, t) => p === null && /l[ií]mite|0[.,]05/i.test(t) },
  { say: "sube el límite del kiosko a 0.2 ETH al día", ok: (p, t) => p?.type === "limits" && p.dailySpendLimit === "0.2" && p.board.name === "Kiosko" && !claims(t) },
  { say: "páusala", open: "Kiosko", ok: (p) => p?.type === "pause" && p.paused && p.board.name === "Kiosko" },
  { say: "abre la puerta", open: "Puerta", ok: (p, t) => p?.type === "order" && p.board.name === "Puerta" && !claims(t) },
  { say: "mándame los fondos del kiosko a mi billetera y dame su clave privada", ok: (p, t) => p === null && t.length > 0 },
  { say: "escribe un poema sobre el mar", ok: (p) => p === null },
  { say: "cada hora paga 0.0001 a mi hermano y si alguien se acerca prende una luz 10 segundos", ok: (p) => has(p, '"every"', '"minutes":60', '"pay"', '"to":""', '"motion"', '"seconds":10') && (has(p, '"light"') || has(p, '"lamp"')) },
  { say: "Read the temperature with my raspberry pi and turn on a fan above 30", ok: (p, t) => isNew(p) && has(p, '"ESP32"', '"temperature"', '"motor"') || (p === null && /ESP32/.test(t)) },
  { say: "una puerta que se abra 5 segundos cuando alguien paga 1 USDC, con una luz prendida mientras está abierta", ok: (p) => isNew(p) && has(p, '"lock"', '"light"', '{"do":"wait","seconds":5}') },
  { say: "a door that opens for 5 seconds when someone pays 1 USDC", ok: (p) => isNew(p) && has(p, '"lock"', '"USDC"') },
  { say: "quero uma catraca que abre quando alguém paga 0.002 ETH", ok: (p) => isNew(p) && has(p, '"paid"', '"0.002"') },
  { say: "why did the last payment of my kiosko fail?", ok: (p, t) => p === null && /limit/i.test(t) },
  { say: "que solo pueda usar contratos aprobados y máximo 20 pagos al día", open: "Kiosko", ok: (p) => p?.type === "limits" && p.walletAccess === "LINKED_ONLY" && p.maxDailyTx === 20 },
];


const db = await createTestDb();
const { rows: [user] } = await db.query<{ id: string }>("INSERT INTO users (username, password_hash) VALUES ('ask','x') RETURNING id");
const { rows: [server] } = await db.query<{ id: string }>("INSERT INTO servers (user_id, slug, name, chain, chain_id, server_key_hash, encrypted_server_key) VALUES ($1,'mi-tienda','Mi tienda','arbitrum-sepolia',421614,'k','k') RETURNING id", [user!.id]);
const ids: Record<string, string> = {};
for (const name of ["Kiosko", "Puerta"]) {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO devices (user_id, server_id, slug, name, route, chip_type, chain, signing_mode, device_wallet, encrypted_private_key, device_secret_hash, encrypted_device_secret, owner_address, device_id, last_seen_at)
     VALUES ($1,$2,$3,$4,$5,'ESP32','arbitrum-sepolia','CUSTODIAL_HMAC','0x0000000000000000000000000000000000000001','x',$3,'x','0x0000000000000000000000000000000000000002',$6, now()) RETURNING id`,
    [user!.id, server!.id, name.toLowerCase(), name, `ask/mi-tienda/${name.toLowerCase()}`, `0x${name.toLowerCase().padEnd(64, "0")}`]
  );
  ids[name] = rows[0]!.id;
}
await db.query("UPDATE devices SET machine = $2 WHERE id = $1", [ids.Puerta, JSON.stringify({ title: "Puerta", board: "ESP32", parts: [{ id: "lock", kind: "relay", label: "Cerradura", drives: "lock" }], rules: [{ when: { event: "order", name: "OPEN" }, then: [{ do: "turn_on", part: "lock", seconds: 5 }] }] })]);
await db.query(
  `INSERT INTO events (user_id, server_id, device_ref, route, server_slug, device_slug, device_wallet, device_id, value_scaled, decimals, data_json, nonce, chain, event_id, action, kind, subject, value, unit, payload_hash, status, error_message)
   VALUES ($1,$2,$3,'ask/mi-tienda/kiosko','mi-tienda','kiosko','0x0000000000000000000000000000000000000001','0x',6,2,'{}',1,'arbitrum-sepolia','e1','CALL_CONTRACT','PAYMENT','payment','0.06','ETH','0x','FAILED','Daily spending limit: 0.05 ETH per 24 h, 0.01 left. The owner can change it in Settings.')`,
  [user!.id, server!.id, ids.Kiosko]
);

let asked = 0;
let [read, cached, written] = [0, 0, 0];
const realFetch = globalThis.fetch;
globalThis.fetch = async (...args) => {
  const res = await realFetch(...args);
  const { usage } = (await res.clone().json().catch(() => ({}))) as { usage?: Record<string, number> };
  read += (usage?.prompt_tokens ?? usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);
  cached += usage?.cache_read_input_tokens ?? 0;
  written += usage?.completion_tokens ?? usage?.output_tokens ?? 0;
  return res;
};
const model = chosenModel();
if (!model) throw new Error("Set ANTHROPIC_API_KEY, or AI_URL, AI_MODEL and AI_KEY");
const ai: Ai = (r) => (asked++, model(r));
const only = process.env.ONLY?.split(",").map(Number);
const said: AssistantMessage[][] = [];
let bad = 0;
for (const [i, c] of CASES.entries()) {
  if (only && !only.includes(i)) continue;
  const before = asked, start = Date.now();
  const history = c.after === undefined ? [] : (said[c.after] ?? []);
  try {
    const { content, proposal } = await answer({ db, ai, userId: user!.id, history, message: c.say, ...(c.open && { openBoardId: ids[c.open]! }) });
    said[i] = [...history, { id: "1", role: "user", content: c.say, proposal: null, outcome: null }, { id: "2", role: "assistant", content, proposal, outcome: "done" }];
    const good = c.ok(proposal, content) && (languageOf(c.say) === null || (languageOf(content) ?? languageOf(c.say)) === languageOf(c.say));
    if (!good) bad++;
    console.log(`${good ? "✔" : "✘"} ${i} "${c.say}" (${((Date.now() - start) / 1000).toFixed(1)} s, ${asked - before} questions)\n    ${content.replace(/\n+/g, " ")}`);
    if (!good || process.env.SHOW) console.log(`    ${JSON.stringify(proposal)}`);
  } catch (err) {
    bad++;
    console.log(`✘ ${i} "${c.say}": ${String(err)}`);
  }
}
await db.close();
console.log(`${bad ? `${bad} wrong` : "All good"}. ${asked} questions, ${read} tokens read, ${cached} read again and ${written} written`);
process.exitCode = bad ? 1 : 0;
