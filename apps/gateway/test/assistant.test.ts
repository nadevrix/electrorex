import "./env.js";
import { api, createServerWithDevice, createTestApp, registerUser } from "./helpers.js";
import { languageOf } from "../src/assistant/language.js";
import { sampleMachines } from "./machines.js";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { claudeAi } from "../src/assistant/claude.js";
import { AiUnavailableError, httpAi, inLine, type ChatAnswer, type ChatRequest } from "../src/assistant/model.js";
import { config } from "../src/config/env.js";
import { checkMachine, viewMachine } from "../src/machine/index.js";
import { MACHINE_BOARDS } from "../src/machine/parts.js";

const SODA = {
  title: "Soda machine",
  board: "ESP32",
  parts: [{ id: "dispenser", kind: "relay", label: "Dispenser", drives: "dispenser" }],
  rules: [{ when: { event: "paid", amount: "0.001" }, then: [{ do: "turn_on", part: "dispenser", seconds: 2 }] }],
};

describe("machines", () => {
  it("writes the wires and the program of every sample, with nothing left out", () => {
    for (const board of MACHINE_BOARDS) {
      for (const sample of sampleMachines(board)) {
        const { machine, problems } = checkMachine(sample);
        assert.deepEqual(problems, [], `${board} ${sample.title}`);
        const { parts, program, rules } = viewMachine(machine);
        assert.equal(rules.length, sample.rules.length);
        const pins = parts.flatMap((p) => p.wires.filter((w) => !/^(5V|3V3|3\.3|GND|VIN|VU)/i.test(w.to)).map((w) => w.to));
        assert.equal(new Set(pins).size, pins.length, `two wires on one pin: ${board} ${sample.title} ${pins}`);
        // An Arduino keeps no keys: its Wi-Fi module has them.
        for (const mark of board === "ARDUINO" ? [] : ["{{ROUTE}}", "{{SECRET}}"]) assert.ok(program.code.includes(mark), `${board} ${sample.title} ${mark}`);
      }
    }
  });

  it("explains what is wrong instead of writing a program that cannot work", () => {
    const wrong = (change: object) => checkMachine({ ...SODA, ...change }).problems.join(" ");
    assert.match(wrong({ rules: [] }), /at least one rule/);
    assert.match(wrong({ parts: [...SODA.parts, { id: "lamp", kind: "light", label: "Lamp" }] }), /"lamp" is never used/);
    assert.match(wrong({ rules: [...SODA.rules, { when: { event: "paid", amount: "0.002" }, then: SODA.rules[0]!.then }] }), /Only one price/);
    assert.match(wrong({ board: "RASPBERRY_PI", parts: [...SODA.parts, { id: "t", kind: "temperature", label: "T" }], rules: [{ when: { event: "above", part: "t", value: 3 }, then: SODA.rules[0]!.then }] }), /use an ESP32/);
    assert.match(wrong({ rules: [{ when: { event: "paid", amount: "free" }, then: SODA.rules[0]!.then }] }), /amount/);
  });

  it("keeps what people write out of the code", () => {
    const evil = '"); system("rm -rf /"); //\n#define X';
    const { machine } = checkMachine({ ...SODA, title: evil, parts: [{ ...SODA.parts[0], label: evil }] });
    const { code } = viewMachine(machine).program;
    assert.ok(!/^\s*system\(/m.test(code) && !/^#define X/m.test(code));
  });

  it("writes the function of a contract in its own words, not as it came", () => {
    const call = (fn: string, args: unknown[] = [1], board = "ESP32") =>
      checkMachine({ ...SODA, board, rules: [{ when: SODA.rules[0]!.when, then: [...SODA.rules[0]!.then, { do: "call_contract", contract: `0x${"11".repeat(20)}`, who: "Store", function: fn, args }] }] });
    const { machine, problems } = call('buy(uint256 id) returns (uint256)\nsystem("x");');
    assert.deepEqual(problems, []);
    assert.equal((machine.rules[0]!.then[1] as { function: string }).function, "buy(uint256)");
    for (const board of ["ESP32", "RASPBERRY_PI"]) {
      assert.ok(!viewMachine(call('buy(uint256)\n returns (uint256)\nimport os', [1], board).machine).program.code.includes("import os\n"));
    }
    // A comment that ends in "\\" would swallow the next line of a C++ program.
    const { code } = viewMachine(call("say(string)", ["\\"]).machine).program;
    assert.ok(!code.split("\n").some((line) => line.startsWith("//") && line.includes("\\")));
    assert.deepEqual(call("swap((uint256,address)[],bool)", [[], true]).problems, []);
  });

  it("keeps accents in what people read, and out of the names of the program", () => {
    const { machine } = checkMachine({ ...SODA, title: "Máquina de café", parts: [{ id: "café", kind: "relay", label: "Café", drives: "dispenser" }], rules: [{ when: { event: "order", name: "ábrete" }, then: [{ do: "turn_on", part: "café", seconds: 1 }] }] });
    assert.deepEqual([machine.title, machine.parts[0]!.id, machine.parts[0]!.label, machine.rules[0]!.when], ["Máquina de café", "cafe", "Café", { event: "order", name: "ABRETE" }]);
  });

  it("has a limit for the size of a machine", () => {
    const pay = { do: "call_contract", contract: "", who: "Shop", function: "buy(string)", args: ["x".repeat(290)] };
    const { problems } = checkMachine({ ...SODA, rules: [...SODA.rules, ...["A", "B", "C"].map((name) => ({ when: { event: "order", name }, then: Array(20).fill(pay) }))] });
    assert.deepEqual(problems, ["This machine is too long: use fewer rules or steps."]);
  });

  it("does not call long what the person sees as four steps", () => {
    const kinds = ["dispenser", "bell", "lamp"];
    const parts = [...SODA.parts, { id: "bell", kind: "buzzer", label: "Bell" }, { id: "lamp", kind: "light", label: "Lamp" }];
    const then = [{ do: "pay", to: "", who: "Shop", amount: "0.001" }, ...kinds.map((part, i) => ({ do: "turn_on", part, seconds: i + 1, together: i < 2 }))];
    const first = checkMachine({ ...SODA, parts, rules: [{ when: SODA.rules[0]!.when, then }] });
    assert.deepEqual([first.problems, first.machine.rules[0]!.then.length], [[], 10]);
    // It is checked again when it is saved.
    assert.deepEqual(checkMachine(first.machine), first);
  });

  it("turns on things together, each one for its own time", () => {
    const parts = [...SODA.parts, { id: "lamp", kind: "light", label: "Lamp" }];
    const { machine, problems } = checkMachine({ ...SODA, parts, rules: [{ when: SODA.rules[0]!.when, then: [{ do: "turn_on", part: "dispenser", seconds: 5, together: true }, { do: "turn_on", part: "lamp", seconds: 7 }, { do: "record", what: "sale" }] }] });
    assert.deepEqual(problems, []);
    assert.deepEqual(machine.rules[0]!.then, [
      { do: "turn_on", part: "dispenser" },
      { do: "turn_on", part: "lamp" },
      { do: "wait", seconds: 5 },
      { do: "turn_off", part: "dispenser" },
      { do: "wait", seconds: 2 },
      { do: "turn_off", part: "lamp" },
      { do: "record", what: "sale" },
    ]);
  });

  it("knows the language of a question, or says that it does not", () => {
    const asked = ["a door that opens when someone pays", "una puerta que se abra cuando alguien paga", "uma porta que abre quando alguém paga", "ouvre la porte quand je paie", "páusala", "Kiosko"];
    assert.deepEqual(asked.map(languageOf), ["English", "Spanish", "Portuguese", "French", null, null]);
  });

  it("accepts one thing alone where a list is expected", () => {
    const { machine, problems } = checkMachine({ ...SODA, rules: { when: SODA.rules[0]!.when, then: SODA.rules[0]!.then[0] } });
    assert.deepEqual([problems, machine.rules.length, machine.rules[0]!.then.length], [[], 1, 1]);
  });
});

describe("assistant", () => {
  let gw: Awaited<ReturnType<typeof createTestApp>>;
  let ana: string, bob: string;
  let kiosk: { id: string }, slug: string;
  let script: Array<Partial<ChatAnswer> | Error> = [];
  let asked: ChatRequest[] = [];
  /** What the first question waits for. */
  let thinking: Promise<void> | undefined;
  const call = (name: string, args: unknown) => ({ toolCalls: [{ id: "c1", type: "function" as const, function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }] });

  before(async () => {
    gw = await createTestApp(undefined, async (request) => {
      asked.push(structuredClone(request));
      const next = script.shift() ?? { content: "Done talking." };
      if (asked.length === 1) await thinking;
      if (next instanceof Error) throw next;
      return { content: "", toolCalls: [], ...next };
    });
    [ana, bob] = [await registerUser(gw.app, "ana_rex"), await registerUser(gw.app, "bob_rex")];
    const made = await createServerWithDevice(gw.app, ana, { server: "Shop", device: "Kiosk" });
    [kiosk, slug] = [made.device, made.server.slug];
  });
  after(async () => { await gw.app.close(); await gw.db.close(); });
  beforeEach(async () => {
    [script, asked, thinking] = [[], [], undefined];
    await gw.db.query("DELETE FROM assistant_messages");
  });

  const say = (message: string, token = ana, extra: object = {}) => api(gw.app, "POST", "/v1/assistant", { token, body: { message, ...extra } });

  it("prepares a machine that only the person can put on a board", async () => {
    script = [call("build_machine", SODA), { content: "If you approve it, it sells soda." }];
    const { status, body } = await say("a soda machine");
    assert.equal(status, 200);
    const [question, reply] = body.messages;
    assert.deepEqual([question.role, reply.role, reply.content, reply.outcome], ["user", "assistant", "If you approve it, it sells soda.", null]);
    assert.deepEqual([reply.proposal.type, reply.proposal.board, reply.proposal.machine.title], ["machine", null, "Soda machine"]);
    const { rows } = await gw.db.query<{ machine: unknown }>("SELECT machine FROM devices");
    assert.ok(rows.every((r) => r.machine === null));

    const saved = await api(gw.app, "POST", `/v1/devices/${kiosk.id}/machine`, { token: ana, body: reply.proposal.machine });
    assert.equal(saved.status, 200);
    assert.equal((await api(gw.app, "GET", `/v1/devices/${kiosk.id}/machine`, { token: ana })).body.view.machine.title, "Soda machine");
    assert.equal((await api(gw.app, "POST", `/v1/assistant/${reply.id}/outcome`, { token: ana, body: { outcome: "done" } })).status, 200);
    assert.equal((await api(gw.app, "GET", "/v1/assistant", { token: ana })).body.messages[1].outcome, "done");
  });

  it("tells the model what was wrong, and lets it correct it", async () => {
    script = [call("build_machine", "{not json"), call("build_machine", { ...SODA, rules: [] }), call("build_machine", SODA), { content: "Ready." }];
    const { body } = await say("soda");
    assert.equal(body.messages[1].proposal.machine.title, "Soda machine");
    const told = asked.at(-1)!.messages.filter((m) => m.role === "tool").map((m) => m.content);
    assert.match(told[0]!, /not valid JSON/);
    assert.match(told[1]!, /at least one rule/);
  });

  it("keeps the machines that a board had, to go back to one of them", async () => {
    const { device } = await createServerWithDevice(gw.app, ana, { server: "Versions", device: "Kiosk 2" });
    const url = `/v1/devices/${device.id}/machine`;
    const put = async (machine: object) => assert.equal((await api(gw.app, "POST", url, { token: ana, body: machine })).status, 200);
    const read = async () => {
      const { view, earlier } = (await api(gw.app, "GET", url, { token: ana })).body;
      return [view?.machine.title ?? null, earlier.map((v: { machine: { title: string } }) => v.machine.title)];
    };
    const named = (title: string) => ({ ...SODA, title });
    assert.deepEqual(await read(), [null, []]);
    await put(named("One"));
    await put(named("Two"));
    await put(named("Three"));
    assert.deepEqual(await read(), ["Three", ["Two", "One"]]);
    const { earlier } = (await api(gw.app, "GET", url, { token: ana })).body;
    assert.deepEqual(earlier[1].rules, [{ when: "When someone pays 0.001 ETH", then: ["turn on Dispenser for 2 s"] }]);
    await put(earlier[1].machine);
    assert.deepEqual(await read(), ["One", ["Three", "Two"]]);
    await put(named("One"));
    assert.deepEqual(await read(), ["One", ["Three", "Two"]]);

    // Writing the address that was missing is not another machine; changing it afterwards is.
    const pays = (to: string) => ({ ...named("Pays"), rules: [{ when: SODA.rules[0]!.when, then: [...SODA.rules[0]!.then, { do: "pay", to, who: "Shop", amount: "0.001" }] }] });
    await put(pays(""));
    await put(pays(`0x${"11".repeat(20)}`));
    assert.deepEqual(await read(), ["Pays", ["One", "Three", "Two"]]);
    await put(pays(`0x${"22".repeat(20)}`));
    assert.deepEqual(await read(), ["Pays", ["Pays", "One", "Three", "Two"]]);

    for (let i = 0; i < 25; i++) await put(named(`M${i}`));
    assert.equal((await read())[1].length, 19);
    assert.equal((await api(gw.app, "GET", url, { token: bob })).status, 404);
  });

  it("offers a ready machine without asking the model, and remembers it", async () => {
    script = [];
    asked.length = 0;
    const { body, status } = await api(gw.app, "POST", "/v1/assistant", { token: ana, body: { message: "A soda machine", machine: SODA } });
    assert.deepEqual([status, asked.length, body.messages[1].proposal.machine.title], [200, 0, "Soda machine"]);
    assert.equal((await api(gw.app, "POST", "/v1/assistant", { token: ana, body: { message: "x", machine: { ...SODA, rules: [] } } })).status, 400);
    script = [{ content: "Done." }];
    await say("add a light");
    assert.ok(JSON.stringify(asked[0]).includes("Soda machine"));
  });

  it("puts the questions in line when the model is busy, and answers them in order", async () => {
    let free = 2;
    const order: string[] = [];
    const opens = Date.now() + 300;
    const model = async (r: ChatRequest) => {
      const name = String(r.messages[0]!.content);
      if (Date.now() < opens && free-- <= 0) throw new AiUnavailableError(false, "busy", Math.max(20, opens - Date.now()));
      order.push(name);
      return { content: name, toolCalls: [] };
    };
    const ask = inLine(model);
    const names = ["a", "b", "c", "d", "e"];
    const answers = await Promise.all(names.map((n) => ask({ messages: [{ role: "user", content: n }] } as never)));
    assert.deepEqual([answers.map((a) => a.content), order], [names, names]);

    // Nobody waits for something that will not come back soon.
    await assert.rejects(inLine(async () => { throw new AiUnavailableError(true, "no credit"); })({} as never), (err: AiUnavailableError) => err.usedUp);
    await assert.rejects(inLine(async () => { throw new AiUnavailableError(false, "busy", 60_000); }, 100)({} as never), AiUnavailableError);
  });

  it("tells a busy service from one without credit", async () => {
    const real = globalThis.fetch;
    const ask = async (status: number, body: string, headers: Record<string, string> = {}) => {
      globalThis.fetch = async () => new Response(body, { status, headers });
      const err = await httpAi({ url: "http://model", key: "k", model: "m" })({} as never).then(() => null, (e: AiUnavailableError) => e);
      return [err!.usedUp, err!.retryInMs];
    };
    try {
      assert.deepEqual(await ask(429, "Rate limit exceeded; retry later", { "retry-after": "13" }), [false, 13_250]);
      assert.deepEqual(await ask(429, "You exceeded your current quota"), [true, undefined]);
      assert.deepEqual(await ask(402, "Add funds"), [true, undefined]);
      assert.deepEqual(await ask(403, ""), [true, undefined]);
      assert.deepEqual(await ask(500, "oops"), [false, undefined]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("speaks to Claude in its own format, and gives it back its answers untouched", async () => {
    const real = globalThis.fetch;
    const sent: any[] = [];
    const reply = (stop_reason: string) => ({
      type: "message", role: "assistant", model: "m", stop_reason, usage: {},
      content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: "Looking." }, { type: "tool_use", id: "t1", name: "look_at_board", input: { board: "Kiosk" } }],
    });
    let next: () => Response = () => Response.json(reply("tool_use"));
    globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(String(init!.body))); return next(); };
    try {
      const ai = claudeAi({ key: "k", model: "claude-haiku-5-5" });
      const tools = [{ type: "function", function: { name: "look_at_board", description: "Looks", parameters: { type: "object", properties: {} } } }];
      const request: ChatRequest = { messages: [{ role: "system", content: "You are Rex" }, { role: "user", content: "why?" }], tools, max_tokens: 3000, reasoning_effort: "low" };
      const first = await ai(request);
      assert.deepEqual([first.content, first.toolCalls], ["Looking.", [{ id: "t1", type: "function", function: { name: "look_at_board", arguments: '{"board":"Kiosk"}' } }]]);
      assert.deepEqual([sent[0].system[0].text, sent[0].messages, sent[0].tools[0].name, sent[0].output_config], ["You are Rex", [{ role: "user", content: "why?" }], "look_at_board", { effort: "low" }]);

      const results = ["t1", "t2"].map((id) => ({ role: "tool" as const, tool_call_id: id, content: "It is paused" }));
      await ai({ ...request, messages: [...request.messages, { role: "assistant", content: first.content, tool_calls: first.toolCalls, raw: first.raw }, ...results] });
      assert.deepEqual(sent[1].messages[1], { role: "assistant", content: reply("").content });
      assert.deepEqual(sent[1].messages[2].content.map((b: any) => [b.type, b.tool_use_id]), [["tool_result", "t1"], ["tool_result", "t2"]]);
      assert.equal(sent[1].messages.length, 3);

      // Cut short: half a call is not run.
      next = () => Response.json(reply("max_tokens"));
      assert.deepEqual((await ai(request)).toolCalls, []);

      const fails = async (status: number, type: string, message: string, headers: Record<string, string> = {}) => {
        next = () => Response.json({ type: "error", error: { type, message } }, { status, headers });
        const before = sent.length;
        const err = await ai(request).then(() => null, (e: AiUnavailableError) => e);
        return [err instanceof AiUnavailableError, err!.usedUp, err!.retryInMs, sent.length - before];
      };
      assert.deepEqual(await fails(429, "rate_limit_error", "Slow down", { "retry-after": "13" }), [true, false, 13_250, 1]);
      assert.deepEqual(await fails(529, "overloaded_error", "Overloaded"), [true, false, 10_250, 1]);
      assert.deepEqual(await fails(401, "authentication_error", "invalid x-api-key"), [true, true, undefined, 1]);
      assert.deepEqual(await fails(400, "invalid_request_error", "Your credit balance is too low"), [true, true, undefined, 1]);
      assert.deepEqual(await fails(400, "invalid_request_error", "You have reached your specified API usage limits."), [true, true, undefined, 1]);
      assert.deepEqual(await fails(500, "api_error", "oops"), [true, false, undefined, 1]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("shows a machine to the API keys of its project only", async () => {
    const other = await createServerWithDevice(gw.app, ana, { server: "Other", device: "Door" });
    const keyOf = async (project: string) => (await api(gw.app, "POST", `/v1/servers/${project}/api-keys`, { token: ana, body: { name: "k" } })).body.apiKey as string;
    const read = async (token: string) => (await api(gw.app, "GET", `/v1/devices/${kiosk.id}/machine`, { token })).status;
    assert.deepEqual([await read(ana), await read(await keyOf(slug)), await read(await keyOf(other.server.slug)), await read(bob)], [200, 200, 404, 404]);
  });

  it("answers with one question when the explanation comes with the proposal", async () => {
    script = [call("build_machine", { ...SODA, say: "If you approve it, it sells soda." })];
    const { body } = await say("a soda machine");
    assert.equal(asked.length, 1);
    assert.deepEqual([body.messages[1].content, body.messages[1].proposal.machine.title], ["If you approve it, it sells soda.", "Soda machine"]);
  });

  it("does not repeat what it said of a proposal that was wrong", async () => {
    script = [call("build_machine", { ...SODA, rules: [], say: "It sells soda." }), { content: "What should it do?" }];
    const { body } = await say("a machine");
    assert.deepEqual([body.messages[1].content, body.messages[1].proposal], ["What should it do?", null]);
  });

  it("stops asking after a few turns", async () => {
    script = Array.from({ length: 9 }, () => call("build_machine", { ...SODA, rules: [] }));
    const { body } = await say("soda");
    assert.equal(asked.length, 4);
    assert.equal(body.messages[1].proposal, null);
    assert.ok(body.messages[1].content.length > 0);
  });

  it("does not replace what a board does unless the person means that board", async () => {
    const pick = call("build_machine", { ...SODA, board_name: "Kiosk" });
    script = [pick, {}];
    assert.equal((await say("a soda machine")).body.messages[1].proposal.board, null);
    script = [pick, {}];
    assert.equal((await say("turn my kiosk into a soda machine")).body.messages[1].proposal.board.id, kiosk.id);
    script = [pick, {}];
    assert.equal((await say("sell soda here", ana, { board: kiosk.id })).body.messages[1].proposal.board.id, kiosk.id);
  });

  it("prepares limits, pauses, orders and contracts", async () => {
    const propose = async (name: string, args: object) => {
      script = [call(name, { board_name: "kiosk", ...args }), {}];
      return (await say("do it")).body.messages[1].proposal;
    };
    const board = { id: kiosk.id, name: "Kiosk" };
    assert.deepEqual(await propose("set_limits", { daily_eth: "0.2", daily_actions: 20, only_approved_contracts: true }), { type: "limits", board, dailySpendLimit: "0.2", maxDailyTx: 20, walletAccess: "LINKED_ONLY" });
    assert.deepEqual(await propose("set_limits", { daily_eth: "none" }), { type: "limits", board, dailySpendLimit: null });
    assert.deepEqual(await propose("pause_board", { paused: true }), { type: "pause", board, paused: true });
    assert.deepEqual(await propose("send_order", { order: "open door" }), { type: "order", board, action: "OPEN_DOOR" });
    assert.equal(await propose("send_order", { order: "" }), null);
    assert.equal(await propose("set_limits", { daily_eth: "-1" }), null);
    const contract = { name: "Shop", address: "0x40f78b3f78c7e0060f7b0dcbee954080036a40a6", functions: ["buy(uint256)"] };
    assert.deepEqual(await propose("approve_contract", contract), { type: "contract", board, project: slug, ...contract });
    // The dashboard sends the functions as they were written.
    const linked = await api(gw.app, "POST", `/v1/servers/${slug}/contracts`, { token: ana, body: { name: "Shop", contractAddress: contract.address, functions: contract.functions } });
    assert.equal(linked.status, 201, JSON.stringify(linked.body));
  });

  it("never sees keys, nor the boards of other people", async () => {
    script = [call("look_at_board", { board_name: "Kiosk" }), {}];
    await say("what is wrong with it?");
    const seen = JSON.stringify(asked);
    const { rows } = await gw.db.query<Record<string, string>>("SELECT encrypted_private_key, encrypted_device_secret, device_secret_hash FROM devices WHERE id = $1", [kiosk.id]);
    for (const secret of Object.values(rows[0]!)) assert.ok(!seen.includes(secret));
    assert.match(asked[1]!.messages.at(-1)!.content!, /"may_spend":"0.05 ETH/);

    asked = [];
    script = [call("look_at_board", { board_name: "Kiosk" }), {}];
    await say("look at the kiosk", bob, { board: kiosk.id });
    assert.ok(!asked[0]!.messages[0]!.content!.includes("Kiosk"));
    assert.match(asked[1]!.messages.at(-1)!.content!, /There is no board called/);
    assert.equal((await api(gw.app, "GET", `/v1/devices/${kiosk.id}/machine`, { token: bob })).status, 404);
    assert.equal((await api(gw.app, "POST", `/v1/devices/${kiosk.id}/machine`, { token: bob, body: SODA })).status, 404);
  });

  it("keeps each conversation private, and forgets it when asked", async () => {
    script = [call("pause_board", { board_name: "Kiosk", paused: true }), { content: "It will stop." }];
    const { body } = await say("pause the kiosk");
    assert.deepEqual((await api(gw.app, "GET", "/v1/assistant", { token: bob })).body.messages, []);
    assert.equal((await api(gw.app, "POST", `/v1/assistant/${body.messages[1].id}/outcome`, { token: bob, body: { outcome: "done" } })).status, 404);

    asked = [];
    await say("and now?");
    // What it proposed goes back as a call, never as text that it could copy instead of calling.
    const [, , made, result] = asked[0]!.messages as any[];
    assert.deepEqual([made.content, made.tool_calls[0].function.name, JSON.parse(made.tool_calls[0].function.arguments)], ["", "pause_board", { board_name: "Kiosk", paused: true, say: "It will stop." }]);
    assert.deepEqual([result.role, result.tool_call_id, result.content], ["tool", made.tool_calls[0].id, "The card is waiting for the person."]);
    await api(gw.app, "DELETE", "/v1/assistant", { token: ana });
    assert.deepEqual((await api(gw.app, "GET", "/v1/assistant", { token: ana })).body.messages, []);
    asked = [];
    await say("hello");
    assert.ok(!JSON.stringify(asked[0]!.messages).includes("It will stop"));
  });

  it("reads again only the last proposals, however long they are", async () => {
    await api(gw.app, "DELETE", "/v1/assistant", { token: ana });
    const pay = { do: "call_contract", contract: "", who: "Shop", function: "buy(string)", args: ["x".repeat(290)] };
    const long = { ...SODA, rules: [...SODA.rules, { when: { event: "order", name: "BUY" }, then: Array(15).fill(pay) }] };
    for (let i = 0; i < 4; i++) {
      const { status } = await api(gw.app, "POST", "/v1/assistant", { token: ana, body: { message: "this one", machine: long } });
      assert.equal(status, 200);
    }
    asked = [];
    script = [{ content: "Hello." }];
    await say("hello");
    const { messages } = asked[0]!;
    assert.deepEqual(messages.filter((m) => m.role === "assistant").map((m: any) => Boolean(m.tool_calls)), [false, false, true, true]);
    assert.ok(JSON.stringify(messages).length < 40_000);
  });

  it("answers with sense when the model cannot, and saves nothing", async () => {
    script = [new AiUnavailableError(true, "no credit")];
    const out = await say("hello");
    assert.deepEqual([out.status, /cannot answer for now/.test(out.body.error)], [503, true]);
    assert.deepEqual((await api(gw.app, "GET", "/v1/assistant", { token: ana })).body.messages, []);
    assert.equal((await say("")).status, 400);
    assert.equal((await say("x".repeat(1001))).status, 400);
    assert.equal((await api(gw.app, "POST", "/v1/assistant", { body: { message: "hi" } })).status, 401);
  });

  it("answers one question at a time for each person", async () => {
    let finish = () => {};
    thinking = new Promise((resolve) => { finish = resolve; });
    const first = say("first");
    while (!asked.length) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal((await say("second")).status, 429);
    assert.equal((await say("mine", bob)).status, 200);
    finish();
    assert.equal((await first).status, 200);
    assert.equal((await say("and now?")).status, 200);
  });

  /** As if these questions had been asked today. */
  const askedToday = (who: string, n: number) =>
    gw.db.query("INSERT INTO assistant_days (day, who, n) VALUES ((now() AT TIME ZONE 'utc')::date, $1, $2) ON CONFLICT (day, who) DO UPDATE SET n = $2", [who, n]);
  const count = async (who: string) => (await gw.db.query<{ n: number }>("SELECT n FROM assistant_days WHERE who = $1", [who])).rows[0]?.n ?? 0;
  const idOf = async (name: string) => (await gw.db.query<{ id: string }>("SELECT id FROM users WHERE username = $1", [name])).rows[0]!.id;

  it("counts a question before asking it, also if it fails or is cleared", async () => {
    const id = await idOf("ana_rex");
    const before = await count(id);
    script = [new AiUnavailableError(false, "busy")];
    assert.equal((await say("hello")).status, 503);
    await api(gw.app, "DELETE", "/v1/assistant", { token: ana });
    assert.equal(await count(id), before + 1);

    await askedToday(id, config.assistantMessagesPerDay);
    asked = [];
    assert.equal((await say("one more")).status, 429);
    assert.equal(asked.length, 0);
    await askedToday(id, 0);
  });

  it("saves an answer whatever characters come in it", async () => {
    script = [{ content: "Hel\u0000lo \ud83d" }];
    const { status, body } = await say("hi\u0000 there");
    assert.deepEqual([status, body.messages.map((m: any) => m.content)], [200, ["hi there", "Hello "]]);
    script = [call("approve_contract", { board_name: "Kiosk", name: "Sh\u0000op", address: `0x${"ab".repeat(20)}`, functions: ["buy(uint256)"], say: "Look at it." })];
    const contract = await say("approve it");
    assert.deepEqual([contract.status, contract.body.messages[1].proposal.name], [200, "Shop"]);
    const pay = { do: "call_contract", contract: "", who: "Shop", function: "buy(string)", args: ["a\u0000"] };
    assert.match(checkMachine({ ...SODA, rules: [...SODA.rules, { when: { event: "order", name: "BUY" }, then: [pay] }] }).problems.join(), /strange characters/);
  });

  it("limits the questions of everyone together, and the ready machines go on", async () => {
    await askedToday("all", config.assistantMessagesPerDayInAll - 1);
    asked = [];
    script = [{ content: "Hello." }];
    // Two people at once, and only one question left.
    const both = await Promise.all([say("hello"), say("hello", bob)]);
    assert.deepEqual([both.map((r) => r.status).sort(), asked.length], [[200, 503], 1]);
    assert.match(both.find((r) => r.status === 503)!.body.error, /ready machines work/);
    const ready = await api(gw.app, "POST", "/v1/assistant", { token: bob, body: { message: "this one", machine: SODA } });
    assert.deepEqual([ready.status, await count("all")], [200, config.assistantMessagesPerDayInAll]);
  });
});
