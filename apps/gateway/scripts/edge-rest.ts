/**
 * What only happens in Cloudflare: the gateway leaves memory when nobody uses it. Checks that a board stays
 * connected and is still served afterwards, that nothing keeps the database awake meanwhile, that a payment is
 * finished after the process is killed, and how many outgoing requests a payment needs (the free plan allows 50).
 *
 *   DATABASE_URL=postgres://… pnpm test:rest
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import pg from "pg";
import { parseEther, type Address } from "viem";
import { startLocalNetwork, stopLocalNetwork } from "./local-network.js";

const PORT = 4120;
const RPC_PORT = 8576;
const SHOP = "0x00000000000000000000000000000000c0ffee01" as Address;
const REST_MS = 28_000; // the database connections close after 15 s, and an idle object leaves memory about 10 s later
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function check(good: unknown, what: string): void {
  console.log(`${good ? "✔" : "✘"} ${what}`);
  if (!good) process.exitCode = 1;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL!;
  const logDir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "electrorex-rest-"));
  // Stands between the gateway and the network, to count what it asks.
  const asked: string[] = [];
  const counter = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    asked.push(JSON.parse(body).method);
    const answer = await fetch(`http://127.0.0.1:${RPC_PORT}`, { method: "POST", headers: { "content-type": "application/json" }, body });
    res.setHeader("content-type", "application/json").end(await answer.text());
  });
  await new Promise<void>((r) => counter.listen(RPC_PORT + 1, "127.0.0.1", r));
  const net = await startLocalNetwork({ rpcPort: RPC_PORT, gatewayPort: PORT, databaseUrl, logDir, edge: true, gatewayRpcUrl: `http://127.0.0.1:${RPC_PORT + 1}` });
  const chain = (method: string, params: unknown[] = []) => net.publicClient.request({ method, params } as never);
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const call = async (url: string, body?: unknown, token?: string) => {
    const res = await fetch(net.gatewayUrl + url, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<any>;
  };
  const { token } = await call("/v1/auth/register", { username: `rest${Date.now() % 1e8}`, password: "rest-password-123" });
  const { server } = await call("/v1/servers", { name: "shop" }, token);
  const { device, deviceSecret } = await call(`/v1/servers/${server.slug}/devices`, { name: "machine", chipType: "ESP32" }, token);
  await net.publicClient.waitForTransactionReceipt({ hash: await net.operator.sendTransaction({ to: device.device_wallet, value: parseEther("0.02") }) });

  const ws = new WebSocket(`${net.gatewayUrl.replace("http", "ws")}/v1/connect`);
  const frames: any[] = [];
  ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)));
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  const next = async (type: string, fits: (f: any) => boolean = () => true) => {
    for (const until = Date.now() + 25_000; Date.now() < until; await pause(10)) {
      const i = frames.findIndex((f) => f.t === type && fits(f));
      if (i >= 0) return frames.splice(i, 1)[0];
    }
    throw new Error(`no ${type}; got ${JSON.stringify(frames)}`);
  };
  const say = (frame: object) => ws.send(JSON.stringify(frame));
  say({ t: "AUTH_HELLO", route: device.route, mode: "device" });
  const { challenge } = await next("AUTH_CHALLENGE");
  say({ t: "AUTH_VERIFY", sig: crypto.createHmac("sha256", deviceSecret).update(`${challenge}.${device.route}`).digest("hex") });
  await next("AUTH_OK");
  const pay = async (id: string) => {
    const began = Date.now();
    say({ t: "WALLET", action: "send", event_id: id, to: SHOP, amount: "0.001" });
    await next("TX_RESULT", (f) => f.id === id && f.status === "QUEUED");
    const end = await next("TX_RESULT", (f) => f.id === id);
    return { status: end.status, ms: Date.now() - began };
  };
  asked.length = 0;
  const first = await pay("first");
  // Each turn ends with a transaction and the wait for its receipt.
  const turns = asked.join(" ").split(/(?<=eth_sendRawTransaction(?: eth_getTransactionReceipt)*) (?!eth_getTransactionReceipt)/).map((t) => t.split(" ").length);
  const { status, ms } = first;
  check(status === "TX_CONFIRMED" && turns.length === 3 && Math.max(...turns) < 25, `a first payment, which also registers the wallet, in ${ms} ms; requests in each turn: ${turns.join(", ")}`);
  asked.length = 0;
  const normal = await pay("normal");
  check(normal.status === "TX_CONFIRMED" && asked.length < 20, `a normal payment in ${normal.ms} ms with ${asked.length} requests`);
  // The worst case for the requests: a network that takes longer to confirm than one turn waits.
  asked.length = 0;
  await chain("evm_setAutomine", [false]);
  const slow = pay("second");
  await pause(7000);
  const inOneTurn = asked.length;
  await chain("evm_setAutomine", [true]);
  await chain("evm_mine");
  check(inOneTurn > 5 && inOneTurn < 45, `a slow payment asks the network ${inOneTurn} times before it leaves the rest for the next turn`);
  const second = await slow;
  check(second.status === "TX_CONFIRMED", `and it ends confirmed, after ${second.ms} ms`);

  const open = async () =>
    Number((await db.query("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()")).rows[0].n);
  for (let waited = 0; waited < REST_MS; waited += 3500) {
    say({ t: "PING" });
    await next("PONG");
    await pause(3500);
  }
  check((await open()) === 0, `at rest, with the board connected, it keeps ${await open()} connections with the database`);
  const began = Date.now();
  await call(`/v1/devices/${device.id}/commands`, { action: "OPEN" }, token);
  const cmd = await next("CMD");
  check(cmd.action === "OPEN", `after resting, a command reaches the board in ${Date.now() - began} ms over the same connection`);
  say({ t: "ASK", id: "q", ask: "balance" });
  check((await next("ANSWER")).value === "0.017", "and it remembers who the board is");

  const paid = async () => Number((await net.publicClient.getBalance({ address: SHOP })) / parseEther("0.001"));
  await chain("evm_setAutomine", [false]);
  await call(`/v1/devices/${device.id}/wallet/send`, { to: SHOP, amount: "0.001", event_id: "cut" }, token);
  await pause(300);
  net.killGateway();
  await pause(300);
  const [{ status: left }] = (await db.query("SELECT status FROM events WHERE event_id = 'cut' AND device_ref = $1", [device.id])).rows;
  await db.query("UPDATE events SET locked_until = NULL WHERE event_id = 'cut' AND device_ref = $1", [device.id]);
  await chain("evm_setAutomine", [true]);
  await chain("evm_mine");
  await net.startGateway();
  await call("/health");
  let ended = "";
  for (let i = 0; i < 40 && ended !== "TX_CONFIRMED"; i++) {
    await pause(500);
    ended = (await db.query("SELECT status FROM events WHERE event_id = 'cut' AND device_ref = $1", [device.id])).rows[0].status;
  }
  check(left !== "TX_CONFIRMED" && ended === "TX_CONFIRMED" && (await paid()) === 4, `killed with a payment ${left}: finished when it came back, ${await paid()} payments of 4`);
  await db.end();
  counter.close();
}

main().then(
  () => (stopLocalNetwork(), process.exit()),
  (err) => (console.error(err), stopLocalNetwork(), process.exit(1))
);
