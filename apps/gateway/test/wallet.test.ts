import "./env.js";
import { api, createServerWithDevice, createTestApp, hw, registerUser } from "./helpers.js";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { decodeFunctionData, encodeAbiParameters, erc20Abi, HttpRequestError, parseAbi, parseEther, verifyMessage, type Address, type Hex } from "viem";
import { EvmAdapter } from "../src/chain/evmAdapter.js";
import type { ChainJob, SignedTx, TokenInfo } from "../src/chain/types.js";
import type { SupportedChainKey } from "../src/config/env.js";
import { coerceArgs, parseFunctionSignature } from "../src/modules/abi.js";

const FRIEND = "0x000000000000000000000000000000000000bEEF";
const TOKEN = "0x00000000000000000000000000000000000070cE";
const NFT = "0x0000000000000000000000000000000000000721" as Address;
const STORE = "0x0000000000000000000000000000000000005708" as Address;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The real adapter with the network replaced by values the tests set. */
class FakeChain extends EvmAdapter {
  live = true;
  balance = parseEther("1");
  tokenBalance: bigint | null = 5_000_000n;
  callResult: { ok: true; data: Hex } | { ok: false; reason: string } = { ok: true, data: "0x" };
  jobs: ChainJob[] = [];
  failure: Error | null = null;

  override isLive() { return this.live; }
  override async getBalance() { return this.balance; }
  override async getToken(_c: SupportedChainKey, token: Address): Promise<TokenInfo | null> {
    if (this.tokenBalance === null) return null;
    return same(token, TOKEN) || token.startsWith("0x75faf") ? { symbol: "USDC", decimals: 6, balance: this.tokenBalance } : null;
  }
  override async getNftStandard(_c: SupportedChainKey, contract: Address) { return same(contract, NFT) ? ("ERC721" as const) : null; }
  override async isContract(_c: SupportedChainKey, address: Address) { return [STORE, NFT, TOKEN].some((a) => same(a, address)); }
  override async tryCall() { return this.callResult; }
  override async getOnchainDevice() { return null; }
  override async submit(job: ChainJob, _onchain: unknown, record: (tx: SignedTx) => Promise<void>) {
    if (this.failure) throw this.failure;
    this.jobs.push(job);
    await record({ txHash: `0x${String(this.jobs.length).padStart(64, "0")}`, rawTx: "0x01", signature: "0x", nonce: 0n });
    return "sent" as const;
  }
  override async waitForReceipt() { return { state: "success" as const, blockNumber: 1n }; }
}

describe("function signatures and arguments", () => {
  it("accepts readable signatures and converts JSON values", () => {
    const buy = parseFunctionSignature("buy(uint256 id, address to, bool gift, uint8[] sizes)", "write");
    assert.deepEqual(coerceArgs(buy, ["115792089237316195423570985008687907853", FRIEND.toLowerCase(), true, [1, "2"]]), [
      115792089237316195423570985008687907853n, FRIEND, true, [1, 2],
    ]);
    assert.equal(parseFunctionSignature("function priceOf(uint256) external view returns (uint256);", "read").name, "priceOf");
  });

  it("explains what is wrong", () => {
    const buy = parseFunctionSignature("buy(uint8)", "write");
    assert.throws(() => coerceArgs(buy, []), /takes 1 argument/);
    assert.throws(() => coerceArgs(buy, [256]), /in range/);
    assert.throws(() => coerceArgs(buy, [1.5]), /whole number/);
    assert.throws(() => coerceArgs(buy, "1"), /JSON array/);
    assert.throws(() => parseFunctionSignature("buy", "write"), /parameter types/);
    assert.throws(() => parseFunctionSignature("buy(foo)", "write"), /not a valid Solidity/);
    assert.throws(() => parseFunctionSignature("priceOf(uint256)", "read"), /what the function returns/);
  });
});

describe("device wallet", () => {
  const chain = new FakeChain();
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let token: string;
  let board: Awaited<ReturnType<typeof createServerWithDevice>>;
  let n = 0;

  const get = (path: string) => hw(ctx.app, "GET", path, board.device.route, board.deviceSecret);
  const post = (path: string, body: unknown) => hw(ctx.app, "POST", `/v1/hw/wallet/${path}`, board.device.route, board.deviceSecret, body);
  const policy = (body: object) => api(ctx.app, "POST", `/v1/devices/${board.device.id}/policy`, { token, body });
  const settle = async (eventId: string) => {
    for (let i = 0; i < 200; i++) {
      const res = await get(`/v1/hw/wallet/actions/${eventId}`);
      if (res.body.status === "TX_CONFIRMED" || res.body.status === "FAILED") return res.body;
      ctx.worker.kick();
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`${eventId} did not settle`);
  };

  before(async () => {
    ctx = await createTestApp(chain);
    token = await registerUser(ctx.app, "alice");
  });
  after(async () => {
    await ctx.app.close();
    await ctx.db.close();
  });
  beforeEach(async () => {
    Object.assign(chain, { live: true, balance: parseEther("1"), tokenBalance: 5_000_000n, callResult: { ok: true, data: "0x" }, jobs: [], failure: null });
    board = await createServerWithDevice(ctx.app, token, { server: `Shop ${++n}` });
  });

  it("shows the board its address, balance and limits", async () => {
    const { status, body } = await get("/v1/hw/wallet");
    assert.equal(status, 200);
    assert.equal(body.address, board.device.device_wallet);
    assert.deepEqual([body.symbol, body.balance, body.access, body.daily_spend_limit, body.spent_today], ["ETH", "1", "OPEN", "0.05", "0"]);
    assert.equal((await get("/v1/hw/wallet/tokens/usdc")).body.balance, "5");
    assert.match((await get("/v1/hw/wallet/tokens/DOGE")).body.error, /Unknown token 'DOGE'.*ETH, USDC/);
  });

  it("pays once per event_id", async () => {
    const body = { event_id: "pay_1", to: FRIEND, amount: "0.01" };
    const first = await post("send", body);
    assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.equal((await settle("pay_1")).status, "TX_CONFIRMED");
    const retry = await post("send", body);
    assert.deepEqual([retry.status, retry.body.cached], [200, true]);
    assert.equal(chain.jobs.length, 1);
    const job = chain.jobs[0]!;
    assert.deepEqual([job.target, job.callValue, job.callData, job.openWallet], [FRIEND, parseEther("0.01"), "0x", true]);
    assert.equal((await get("/v1/hw/wallet")).body.spent_today, "0.01");
  });

  it("sends tokens and NFTs", async () => {
    assert.equal((await post("send", { event_id: "t1", to: FRIEND, amount: "1.5", token: "USDC" })).status, 202);
    await settle("t1");
    assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: chain.jobs[0]!.callData! }).args, [FRIEND, 1_500_000n]);
    assert.equal((await post("send-nft", { event_id: "n1", contract: NFT, token_id: 7, to: FRIEND })).status, 202);
    await settle("n1");
    const nft = decodeFunctionData({ abi: parseAbi(["function safeTransferFrom(address,address,uint256)"]), data: chain.jobs[1]!.callData! });
    assert.deepEqual(nft.args, [board.device.device_wallet, FRIEND, 7n]);
    const list = await api(ctx.app, "GET", `/v1/servers/${board.server.slug}/events`, { token });
    assert.deepEqual(list.body.events.map((e: any) => [e.kind, e.value, e.unit]), [["NFT_TRANSFER", "1", "NFT"], ["PAYMENT", "1.5", "USDC"]]);
  });

  it("calls and reads any contract without linking it", async () => {
    const buy = await post("call", { event_id: "b1", contract: STORE, function: "buy(uint256)", args: [3], value: "0.02" });
    assert.equal(buy.status, 202, JSON.stringify(buy.body));
    await settle("b1");
    assert.deepEqual([chain.jobs[0]!.target, chain.jobs[0]!.callValue], [STORE, parseEther("0.02")]);
    chain.callResult = { ok: true, data: encodeAbiParameters([{ type: "uint256" }], [2n ** 80n]) };
    const price = await post("read", { contract: STORE, function: "priceOf(uint256) returns (uint256)", args: [3] });
    assert.equal(price.body.result, (2n ** 80n).toString());
  });

  it("knows when it has been paid, once per payment", async () => {
    const charge = async (since?: string, amount = "0.001", token?: string) => (await post("incoming", { amount, since, token })).body;
    chain.balance = parseEther("1");
    const start = await charge();
    assert.deepEqual([start.paid, start.received, start.since], [false, "0", parseEther("1").toString()]);

    chain.balance = parseEther("1.0005"); // half of the price
    const half = await charge(start.since);
    assert.deepEqual([half.paid, half.received, half.since], [false, "0.0005", start.since]);

    chain.balance = parseEther("1.0021"); // two customers and a bit more
    const first = await charge(half.since);
    const second = await charge(first.since);
    const third = await charge(second.since);
    assert.deepEqual([first.paid, second.paid, third.paid, third.received], [true, true, false, "0.0001"]);

    chain.balance = parseEther("1.1021"); // the owner loads 0.1: not a hundred sales
    const load = await charge(third.since);
    assert.deepEqual([load.paid, load.since, (await charge(load.since)).paid], [true, parseEther("1.1021").toString(), false]);

    chain.balance = parseEther("0.4"); // the wallet spent something: count from there
    const less = await charge(third.since);
    assert.deepEqual([less.paid, less.since], [false, parseEther("0.4").toString()]);
    chain.balance = parseEther("0.401");
    assert.equal((await charge(less.since)).paid, true);

    chain.tokenBalance = 5_000_000n;
    const token = await charge(undefined, "1.50", "USDC");
    chain.tokenBalance = 6_500_000n;
    assert.equal((await charge(token.since, "1.50", "USDC")).paid, true);
    chain.tokenBalance = 5_000_000n;
    chain.balance = parseEther("1");

    assert.match((await charge("nonsense")).error, /since must be/);
    assert.match((await charge(undefined, "0")).error, /greater than zero/);
  });

  it("signs messages with the key of the wallet", async () => {
    const { body } = await post("sign", { message: "hello" });
    assert.ok(await verifyMessage({ address: board.device.device_wallet, message: "hello", signature: body.signature }));
  });

  it("answers mistakes right away and in plain words", async () => {
    const cases: Array<[string, object, RegExp]> = [
      ["send", { to: "0x123", amount: "1" }, /to is not a valid address/],
      ["send", { to: FRIEND, amount: "abc" }, /amount must be an amount/],
      ["send", { to: FRIEND, amount: "-1" }, /amount must be an amount/],
      ["send", { to: FRIEND, amount: "0" }, /greater than zero/],
      ["send", { to: FRIEND, amount: "0.0000001", token: "USDC" }, /more than 6 decimals/],
      ["send", { to: FRIEND, amount: "6", token: "USDC" }, /Not enough USDC: the wallet has 5 and this needs 6/],
      ["send", { to: FRIEND, amount: "1", token: STORE }, /There is no token at/],
      ["send", { to: board.device.device_wallet, amount: "0.01" }, /own address/],
      ["send-nft", { contract: STORE, token_id: 1, to: FRIEND }, /no NFT collection/],
      ["call", { contract: FRIEND, function: "buy(uint256)", args: [1] }, /There is no contract at/],
      ["call", { contract: STORE, function: "buy(uint256)", args: [] }, /takes 1 argument/],
    ];
    for (const [path, body, expected] of cases) {
      const res = await post(path, body);
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${res.status}`);
      assert.match(res.body.error, expected);
    }
    chain.balance = parseEther("0.001");
    assert.match((await post("send", { to: FRIEND, amount: "0.01" })).body.error, /Not enough ETH: the wallet has 0\.001 and this needs 0\.01/);
    chain.balance = parseEther("1");
    chain.callResult = { ok: false, reason: "sold out" };
    assert.match((await post("call", { contract: STORE, function: "buy(uint256)", args: [1] })).body.error, /would fail: sold out/);
    assert.equal(chain.jobs.length, 0);
  });

  it("never pretends to pay when it is not connected to the network", async () => {
    chain.live = false;
    const res = await post("send", { to: FRIEND, amount: "0.01" });
    assert.equal(res.status, 503);
    assert.match(res.body.error, /not connected to Arbitrum Sepolia/);
  });

  it("keeps the daily spending limit, also with simultaneous requests", async () => {
    const all = await Promise.all(Array.from({ length: 8 }, (_v, i) => post("send", { event_id: `p${i}`, to: FRIEND, amount: "0.02" })));
    assert.deepEqual(all.map((r) => r.status).sort(), [202, 202, 429, 429, 429, 429, 429, 429]);
    assert.match(all.find((r) => r.status === 429)!.body.error, /Daily spending limit: 0\.05 ETH per 24 h, 0\.01 left/);
    assert.equal((await policy({ dailySpendLimit: "0.1" })).status, 200);
    assert.equal((await post("send", { to: FRIEND, amount: "0.02" })).status, 202);
    assert.equal((await policy({ dailySpendLimit: null })).body.dailySpendLimit, null);
    assert.equal((await post("send", { to: FRIEND, amount: "0.5" })).status, 202);
    assert.equal((await policy({ dailySpendLimit: "-1" })).status, 400);
  });

  it("can be restricted to linked contracts and paused", async () => {
    assert.equal((await policy({ walletAccess: "LINKED_ONLY" })).status, 200);
    const buy = { contract: STORE, function: "buy(uint256)", args: [1] };
    for (const [path, body] of [["call", buy], ["send", { to: FRIEND, amount: "0.01" }], ["sign", { message: "x" }]] as const) {
      assert.match((await post(path, body)).body.error, /approved contracts/);
    }
    const abi = parseAbi(["function buy(uint256) payable", "function refund(uint256)"]);
    const link = await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/contracts`, {
      token,
      body: { name: "Store", contractAddress: STORE, abi, allowedFunctions: ["buy"] },
    });
    assert.equal(link.status, 201, JSON.stringify(link.body));
    assert.equal((await post("call", buy)).status, 202);
    assert.equal((await post("call", { ...buy, function: "refund(uint256)" })).status, 400);
    // The same name with other parameters is another function, and the owner did not approve it.
    const other = await post("call", { contract: STORE, function: "buy(uint256,address)", args: [1, FRIEND] });
    assert.deepEqual([other.status, chain.jobs.length <= 1], [400, true]);
    assert.match(other.body.error, /approved contracts/);
    // Without a list of functions, the ones of the ABI are approved, and only those.
    await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/contracts`, { token, body: { name: "Store", contractAddress: STORE, abi } });
    assert.equal((await post("call", { ...buy, function: "refund(uint256)" })).status, 202);
    assert.equal((await post("call", { contract: STORE, function: "refund(uint256,address)", args: [1, FRIEND] })).status, 400);
    await api(ctx.app, "POST", `/v1/devices/${board.device.id}/kill`, { token, body: { isActive: false } });
    assert.equal((await post("call", buy)).status, 403);
  });

  it("counts a contract approved twice as one, however its address is written", async () => {
    const contracts = `/v1/servers/${board.server.slug}/contracts`;
    const abi = parseAbi(["function buy(uint256) payable", "function refund(uint256)"]);
    const written = ["0x00000000000000000000000000000000000AbCdE", "0x00000000000000000000000000000000000abcde"];
    await api(ctx.app, "POST", contracts, { token, body: { name: "Shop", contractAddress: written[0], abi } });
    // Approved again with fewer functions: the earlier, wider approval must not stay in force.
    await api(ctx.app, "POST", contracts, { token, body: { name: "Shop", contractAddress: written[1], abi, allowedFunctions: ["buy"] } });
    const list = (await api(ctx.app, "GET", contracts, { token })).body.contracts.filter((c: any) => c.contract_address.toLowerCase() === written[1]);
    assert.equal(list.length, 1);
    assert.deepEqual(list[0].allowed_functions, ["buy"]);
  });

  it("does not send what was waiting when the owner stopped the board or closed its wallet", async () => {
    const url = `/v1/devices/${board.device.id}`;
    const sent = () => chain.jobs.filter((j) => j.route === board.device.route).length;
    const waiting = async (id: string, act: () => Promise<unknown>) => {
      // Nothing is sent until the owner has acted: the worker sees it afterwards.
      const { kick } = ctx.worker;
      ctx.worker.kick = () => {};
      try {
        assert.equal((await post("send", { event_id: id, to: FRIEND, amount: "0.01" })).status, 202);
        await act();
      } finally {
        ctx.worker.kick = kick;
      }
      await ctx.worker.drain();
      const { rows } = await ctx.db.query<{ status: string; error_message: string }>("SELECT status, error_message FROM events WHERE route = $1 AND event_id = $2", [board.device.route, id]);
      return rows[0]!;
    };
    const paused = await waiting("late_1", () => api(ctx.app, "POST", `${url}/kill`, { token, body: { isActive: false } }));
    assert.deepEqual([paused.status, paused.error_message], ["FAILED", "The board was paused before this was sent."]);
    await api(ctx.app, "POST", `${url}/kill`, { token, body: { isActive: true } });
    const closed = await waiting("late_2", () => policy({ walletAccess: "LINKED_ONLY" }));
    assert.deepEqual([closed.status, sent()], ["FAILED", 0]);
    assert.match(closed.error_message, /approved contracts/);

    // The approved contracts are for the board: its owner may send anywhere.
    assert.equal((await api(ctx.app, "POST", `${url}/wallet/send`, { token, body: { event_id: "mine", to: FRIEND, amount: "0.01" } })).status, 202);
    await ctx.worker.drain();
    for (let i = 0; i < 100 && sent() === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(sent(), 1);
  });

  it("does not show the address of our node, which has its key in it", async () => {
    chain.failure = new HttpRequestError({ url: "https://node.example/v2/SECRET", body: { method: "eth_call" }, details: "fetch failed" });
    assert.equal((await post("send", { event_id: "leak", to: FRIEND, amount: "0.01" })).status, 202);
    let shown: string | null = null;
    for (let i = 0; i < 100 && !shown; i++) {
      await ctx.worker.drain();
      shown = (await get("/v1/hw/wallet/actions/leak")).body.error;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.match(shown!, /HTTP request failed/);
    assert.ok(!/SECRET|node\.example/.test(shown!), shown!);
    chain.failure = null;
    await ctx.db.query("UPDATE events SET status = 'FAILED' WHERE event_id = 'leak'");
  });

  it("lets only the owner move funds from the dashboard, without the limits of the board", async () => {
    const url = `/v1/devices/${board.device.id}/wallet`;
    const body = { to: FRIEND, amount: "0.5" };
    const { body: key } = await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/api-keys`, { token, body: { name: "app" } });
    assert.equal((await api(ctx.app, "POST", `${url}/send`, { token: key.apiKey, body })).status, 403);
    assert.equal((await api(ctx.app, "POST", `/v1/devices/${board.device.id}/policy`, { token: key.apiKey, body: { dailySpendLimit: null } })).status, 403);
    const mallory = await registerUser(ctx.app, `mallory${n}`);
    assert.equal((await api(ctx.app, "POST", `${url}/send`, { token: mallory, body })).status, 404);
    assert.equal((await api(ctx.app, "GET", url, { token: mallory })).status, 404);
    assert.equal((await api(ctx.app, "POST", `${url}/send`, { token, body })).status, 202);
    const view = await api(ctx.app, "GET", url, { token });
    assert.deepEqual([view.body.spent_today, view.body.tokens[0].symbol], ["0", "USDC"]);
  });

  it("does not empty the wallet when a field of the withdrawal is misspelled", async () => {
    const taken: (bigint | undefined)[] = [];
    chain.withdrawNative = async (p) => {
      taken.push(p.amountWei);
      return { txHash: `0x${"1".repeat(64)}` as Hex, amountWei: p.amountWei ?? chain.balance, explorerUrl: "" };
    };
    const withdraw = (body: unknown) => api(ctx.app, "POST", `/v1/devices/${board.device.id}/withdraw`, { token, body });
    const wrong = await withdraw({ destination: FRIEND, amount: "0.01" });
    assert.deepEqual([wrong.status, taken.length], [400, 0]);
    assert.match(wrong.body.error, /Unknown field: amount/);
    assert.equal((await withdraw({ destination: FRIEND, amountWei: "5" })).status, 200);
    assert.equal((await withdraw({ destination: FRIEND })).status, 200);
    assert.deepEqual(taken, [5n, undefined]);
  });

  it("shows the wallet even when a known token does not exist on the network", async () => {
    chain.tokenBalance = null;
    const view = await api(ctx.app, "GET", `/v1/devices/${board.device.id}/wallet`, { token });
    assert.deepEqual([view.status, view.body.balance, view.body.tokens], [200, "1", []]);
    assert.match((await get("/v1/hw/wallet/tokens/USDC")).body.error, /There is no token at/);
  });

  it("does not delete a wallet that still holds something", async () => {
    const url = `/v1/servers/${board.server.slug}/devices/${board.device.id}`;
    const refused = await api(ctx.app, "DELETE", url, { token });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /still holds 1 ETH and 5 USDC/);
    chain.balance = 185_888_640_000n; // what taking everything out leaves
    assert.match((await api(ctx.app, "DELETE", url, { token })).body.error, /still holds 5 USDC/);
    chain.tokenBalance = 0n;
    assert.equal((await api(ctx.app, "DELETE", url, { token })).status, 200);
  });

  it("lists every board of the account, and only those of its project to an API key", async () => {
    const other = await createServerWithDevice(ctx.app, token, { server: `Other ${n}` });
    const ids = async (t: string) => (await api(ctx.app, "GET", "/v1/devices", { token: t })).body.devices.map((d: any) => d.id);
    const mine = await ids(token);
    assert.ok(mine.includes(board.device.id) && mine.includes(other.device.id));
    const { body: key } = await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/api-keys`, { token, body: { name: "app" } });
    assert.deepEqual(await ids(key.apiKey), [board.device.id]);
    assert.deepEqual(await ids(await registerUser(ctx.app, `stranger${n}`)), []);
    const { body } = await api(ctx.app, "GET", "/v1/devices", { token });
    assert.doesNotMatch(JSON.stringify(body), /encrypted|sec_live|srv_live/);
  });

  it("obeys the board over its open connection", async () => {
    const address = await ctx.app.listen({ port: 0, host: "127.0.0.1" });
    const ws = new WebSocket(`${address.replace("http", "ws")}/v1/connect`);
    const frames: any[] = [];
    let wake = () => {};
    ws.onmessage = (m) => (frames.push(JSON.parse(String(m.data))), wake());
    await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
    const next = async (type: string) => {
      const until = Date.now() + 3000;
      for (;;) {
        const i = frames.findIndex((f) => f.t === type);
        if (i >= 0) return frames.splice(i, 1)[0];
        assert.ok(Date.now() < until, `no ${type}; got ${JSON.stringify(frames)}`);
        await new Promise<void>((r) => ((wake = r), setTimeout(r, 50)));
      }
    };
    const say = (frame: object) => ws.send(JSON.stringify(frame));
    const route = board.device.route as string;
    try {
      say({ t: "WALLET", action: "send", to: FRIEND, amount: "0.01" });
      assert.match((await next("ERR")).error, /Authenticate first/);
      say({ t: "AUTH_HELLO", route, mode: "device" });
      const { challenge } = await next("AUTH_CHALLENGE");
      say({ t: "AUTH_VERIFY", sig: crypto.createHmac("sha256", board.deviceSecret).update(`${challenge}.${route}`).digest("hex") });
      await next("AUTH_OK");

      say({ t: "WALLET", action: "send", event_id: "ws_1", to: FRIEND, amount: "0.01" });
      const queued = await next("TX_RESULT");
      assert.deepEqual([queued.id, queued.route, queued.error], ["ws_1", route, undefined]);
      assert.equal((await settle("ws_1")).status, "TX_CONFIRMED");
      const jobs = () => chain.jobs.filter((j) => j.route === route);
      assert.deepEqual(jobs().map((j) => [j.target, j.callValue]), [[FRIEND, parseEther("0.01")]]);

      frames.length = 0;
      say({ t: "WALLET", action: "send", event_id: "ws_2", to: FRIEND, amount: "0.9" });
      const refused = await next("TX_RESULT");
      assert.deepEqual([refused.id, refused.status], ["ws_2", "REJECTED"]);
      assert.match(refused.error, /Daily spending limit/);
      say({ t: "WALLET", action: "withdraw", event_id: "ws_3" });
      assert.match((await next("TX_RESULT")).error, /action must be/);
      assert.equal(jobs().length, 1);

      // What a board on a cable asks: every value comes back as text.
      let q = 0;
      const ask = async (question: object) => {
        const id = `q${++q}`;
        say({ t: "ASK", id, ...question });
        const { t: _t, id: answered, ...answer } = await next("ANSWER");
        assert.equal(answered, id);
        return answer;
      };
      assert.deepEqual(await ask({ ask: "address" }), { value: board.device.device_wallet });
      assert.deepEqual(await ask({ ask: "balance" }), { value: "1" });
      assert.deepEqual(await ask({ ask: "balance", token: "USDC" }), { value: "5" });
      const { value: since, paid } = await ask({ ask: "incoming", amount: "0.5" });
      assert.deepEqual([since, paid], [parseEther("1").toString(), false]);
      chain.balance = parseEther("1.5");
      assert.deepEqual(await ask({ ask: "incoming", amount: "0.5", since }), { value: parseEther("1.5").toString(), paid: true });
      chain.callResult = { ok: true, data: encodeAbiParameters([{ type: "uint256" }], [7n]) };
      assert.deepEqual(await ask({ ask: "read", contract: STORE, function: "priceOf(uint256) returns (uint256)", args: [1] }), { value: "7" });
      chain.callResult = { ok: true, data: encodeAbiParameters([{ type: "string" }], ["x".repeat(500)]) };
      assert.match((await ask({ ask: "read", contract: STORE, function: "name() returns (string)", args: [] })).error, /too long/);
      const { value: signature } = await ask({ ask: "sign", message: "door opened" });
      assert.ok(await verifyMessage({ address: board.device.device_wallet, message: "door opened", signature }));
      assert.deepEqual(await ask({ ask: "action", event_id: "ws_1" }), { value: "TX_CONFIRMED" });
      assert.deepEqual(await ask({ ask: "action", event_id: "ws_2" }), { value: "UNKNOWN" });
      assert.match((await ask({ ask: "everything" })).error, /ask must be/);

      // A paused board gets the reason, not silence.
      await api(ctx.app, "POST", `/v1/devices/${board.device.id}/kill`, { token });
      assert.match((await ask({ ask: "balance" })).error, /paused/);
      say({ t: "WALLET", action: "send", event_id: "ws_4", to: FRIEND, amount: "0.01" });
      const paused = await next("TX_RESULT");
      assert.deepEqual([paused.id, paused.status], ["ws_4", "REJECTED"]);
    } finally {
      ws.close();
    }
  });

  it("is refused to devices that keep their own key", async () => {
    board = await createServerWithDevice(ctx.app, token, { server: `Edge ${n}`, body: { signingMode: "EDGE_ECDSA", deviceWallet: FRIEND } });
    assert.match((await post("send", { to: TOKEN, amount: "0.01" })).body.error, /keeps its own key/);
    assert.match((await post("sign", { message: "x" })).body.error, /keeps its own key/);
  });
});
