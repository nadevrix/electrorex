import type { MachineBoard } from "./parts.js";
import { ascii, describeRules, type Machine, type Rule, type Step } from "./recipe.js";
import { wire, type WiredPart } from "./wiring.js";

export interface Program {
  file: string;
  language: "arduino" | "python";
  /** With {{SERVER}}, {{ROUTE}} and {{SECRET}} where the data of the board goes. */
  code: string;
  /** Texts in the code that the person has to change. */
  replace: string[];
}

/** What is written where an address is missing. */
const MISSING = "PASTE_THE_ADDRESS";

interface Names {
  /** Address -> name of its constant. */
  constant: (address: string, who: string) => string;
  all: () => Array<{ name: string; address: string; who: string }>;
}

function addressNames(taken: Set<string>): Names {
  const known: Array<{ name: string; address: string; who: string }> = [];
  return {
    constant(address, who) {
      const same = known.find((k) => k.address === address && (address || k.who === who));
      if (same) return same.name;
      const wanted = ascii(who).toUpperCase().replace(/^(THE|MY|YOUR) /, "").replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "A$1").slice(0, 20) || "ADDRESS";
      let name = wanted;
      for (let n = 2; taken.has(name); n++) name = `${wanted}_${n}`;
      taken.add(name);
      known.push({ name, address, who });
      return name;
    },
    all: () => known,
  };
}

const seconds = (n: number) => String(Math.round(n * 10) / 10);
/** A string of C++ or Python. Its content was already limited to printable ASCII. */
const text = (v: string) => JSON.stringify(v);

export function writeProgram(machine: Machine): Program {
  return machine.board === "RASPBERRY_PI" ? python(machine) : arduino(machine);
}

/** A comment is one line: nothing in it may start another one, nor continue in the next (a final "\\" does, in C++). */
const comment = (mark: string, words: string) => `${mark} ${words.replace(/[\p{Cc}\u2028\u2029\\]+/gu, " ")}`;

const header = (machine: Machine, mark: string) => [
  comment(mark, machine.title),
  mark,
  ...describeRules(machine).flatMap((r) => [comment(mark, `${r.when}:`), ...r.then.map((t) => comment(mark, `  - ${t}`))]),
];

const missingOf = (names: Names) => (names.all().some((a) => !a.address) ? [MISSING] : []);

// ---------------------------------------------------------------------------------------------- C++

const MILLIVOLTS: Record<Exclude<MachineBoard, "RASPBERRY_PI">, string> = {
  ESP32: "return analogReadMilliVolts(pin);",
  ESP8266: "return analogRead(pin) * 3300.0 / 1023;",
  ARDUINO: "return analogRead(pin) * 5000.0 / 1023;",
};

function arduino(machine: Machine): Program {
  const board = machine.board as Exclude<MachineBoard, "RASPBERRY_PI">;
  const cable = board === "ARDUINO";
  const wallet = cable ? "board." : "board.wallet.";
  const parts = wire(machine);
  const part = (id: string) => parts.find((p) => p.id === id)!;
  const pin = (p: WiredPart, i = 0) => `PIN_${p.id.toUpperCase()}${p.pins.length > 1 ? ["_TRIG", "_ECHO"][i] : ""}`;
  const names = addressNames(new Set(parts.flatMap((p) => p.pins.map((_, i) => pin(p, i))).concat("HIGH", "LOW", "INPUT", "OUTPUT", "OUT", "IN", "PI")));
  const has = (kind: string) => parts.some((p) => p.kind === kind);
  const events = parts.filter((p) => ["button", "coin_slot", "motion", "door_sensor"].includes(p.kind));
  const numbers = parts.filter((p) => ["temperature", "moisture", "brightness", "distance"].includes(p.kind));
  const orders = machine.rules.flatMap((r, i) => (r.when.event === "order" ? [{ name: r.when.name, i }] : []));
  const usesPause = machine.rules.some((r) => r.then.some((s) => s.do === "wait" || (s.do === "turn_on" && s.seconds)));

  const turn = (id: string, on: boolean) => {
    const p = part(id);
    return p.kind === "servo" ? `moveServo(${pin(p)}, ${on ? 90 : 0});` : `digitalWrite(${pin(p)}, ${on ? "HIGH" : "LOW"});`;
  };
  const token = (t?: string) => (t ? `, ${text(t)}` : "");
  const step = (s: Step, n: number): string[] => {
    const finish = (action: string) => [`auto step${n} = ${action};`, `if (!${wallet}wait(step${n})) return failed();`];
    switch (s.do) {
      case "turn_on":
        return s.seconds ? [turn(s.part, true), `pauseFor(${seconds(s.seconds)});`, turn(s.part, false)] : [turn(s.part, true)];
      case "turn_off":
        return [turn(s.part, false)];
      case "wait":
        return [`pauseFor(${seconds(s.seconds)});`];
      case "pay":
        return finish(`${wallet}send(${names.constant(s.to, s.who)}, ${text(s.amount)}${token(s.token)})`);
      case "call_contract":
        return finish(
          `${wallet}call(${names.constant(s.contract, s.who)}, ${text(s.function)}, ${text(JSON.stringify(s.args))}${s.value ? `, ${text(s.value)}` : ""})`
        );
      case "give_nft":
        return finish(`${wallet}sendNft(${names.constant(s.collection, s.who)}, ${text(s.token_id)}, ${names.constant(s.to, "Who receives it")})`);
      case "record": {
        if (!s.part) return [`board.recordEvent(${text(s.what)}, "1", "times");`];
        const p = part(s.part);
        return [`char value${n}[16];`, `dtostrf(read_${p.id}(), 1, 1, value${n});`, `board.recordEvent(${text(s.what)}, value${n}, ${text(p.unit!)});`];
      }
    }
  };
  const rules = describeRules(machine);
  const bodies = machine.rules.map((r, i) => [`// ${rules[i]!.when}`, `void rule${i + 1}() {`, ...r.then.flatMap((s, n) => step(s, n + 1)).map((l) => `  ${l}`), "}", ""]);

  const out: string[] = [...header(machine, "//"), ""];
  if (cable) {
    out.push("#include <Electrorex.h>", "", "#if defined(HAVE_HWSERIAL1)  // Mega, Leonardo: use the pins RX1 and TX1", "#define cable Serial1", "#else                        // Uno, Nano: pin 2 hears, pin 3 talks", "#include <SoftwareSerial.h>", "SoftwareSerial cable(2, 3);", "#endif", "");
  } else {
    out.push(`#include <${board === "ESP32" ? "WiFi" : "ESP8266WiFi"}.h>`, "#include <Electrorex.h>", "");
  }
  for (const p of parts) p.pins.forEach((value, i) => out.push(`const int ${pin(p, i)} = ${value};  // ${p.label}`));
  if (parts.length) out.push("");
  for (const a of names.all()) out.push(`const char* ${a.name} = ${text(a.address || MISSING)};  // ${a.who}`);
  if (names.all().length) out.push("");
  out.push(...(cable ? ["ElectrorexSerial board(cable);"] : ['ElectrorexDevice board("{{SERVER}}",', '                       "{{ROUTE}}",', '                       "{{SECRET}}");']), "");

  if (events.length && !cable) {
    out.push("// These count what happens even while the board is busy with something else.");
    for (const p of events) {
      const rest = p.kind === "coin_slot" ? 25 : 250;
      out.push(`volatile int seen_${p.id} = 0;`, `void IRAM_ATTR on_${p.id}() {`, "  static uint32_t last = 0;", `  if (millis() - last > ${rest}) seen_${p.id}++;`, "  last = millis();", "}");
    }
    out.push("");
  }
  if (numbers.some((p) => p.kind !== "distance")) out.push("float millivolts(int pin) {", `  ${MILLIVOLTS[board]}`, "}");
  for (const p of numbers) {
    out.push(`float read_${p.id}() {`);
    if (p.kind === "temperature") out.push(`  return (millivolts(${pin(p)}) - 500) / 10;`);
    if (p.kind === "moisture") out.push("  // 2700 is what it reads in dry air, and 1200 in water", `  return constrain((2700 - millivolts(${pin(p)})) * 100 / (2700 - 1200), 0, 100);`);
    if (p.kind === "brightness") out.push(`  return constrain(millivolts(${pin(p)}) / ${cable ? 50 : 33}, 0, 100);`);
    if (p.kind === "distance") {
      out.push(`  digitalWrite(${pin(p, 0)}, HIGH);`, "  delayMicroseconds(10);", `  digitalWrite(${pin(p, 0)}, LOW);`, `  unsigned long echo = pulseIn(${pin(p, 1)}, HIGH, 25000);`, "  return echo ? echo / 58.0 : 400;  // 400: nothing in front");
    }
    out.push("}");
  }
  if (numbers.length) out.push("");
  if (has("servo")) out.push("void moveServo(int pin, int angle) {", "  for (int i = 0; i < 35; i++) {", "    digitalWrite(pin, HIGH);", "    delayMicroseconds(544 + angle * 10);", "    digitalWrite(pin, LOW);", "    delay(18);", "  }", "}", "");
  if (usesPause) out.push("void pauseFor(float seconds) {", "  for (uint32_t start = millis(); millis() - start < seconds * 1000;) {", "    board.loop();", "    delay(5);", "  }", "}", "");
  out.push("// A payment or a call did not go through: the rest of the rule is not done.", "void failed() {", `  Serial.println(${wallet}error());`, "}", "");
  out.push(...bodies.flat());
  if (orders.length) {
    out.push(
      "int order = 0;  // the rule that an order asked for",
      "void onCommand(const ElectrorexCommand& cmd) {",
      ...orders.map((o) => `  if (strcmp(cmd.action, ${text(o.name)}) == 0) order = ${o.i + 1};`),
      "  board.ack(cmd, order != 0);",
      "}",
      ""
    );
  }

  out.push("void setup() {", "  Serial.begin(115200);");
  for (const p of parts) {
    if (p.kind === "distance") out.push(`  pinMode(${pin(p, 0)}, OUTPUT);`, `  pinMode(${pin(p, 1)}, INPUT);`);
    else if (["relay", "servo", "light", "buzzer"].includes(p.kind)) out.push(`  pinMode(${pin(p)}, OUTPUT);`);
    else if (p.kind === "motion") out.push(`  pinMode(${pin(p)}, INPUT);`);
    else if (events.includes(p)) out.push(`  pinMode(${pin(p)}, INPUT_PULLUP);`);
    if (events.includes(p) && !cable) out.push(`  attachInterrupt(digitalPinToInterrupt(${pin(p)}), on_${p.id}, ${["button", "coin_slot"].includes(p.kind) ? "FALLING" : "RISING"});`);
  }
  if (orders.length) out.push("  board.onCommand(onCommand);");
  if (cable) out.push("  cable.begin(9600);", "  board.begin();");
  else out.push('  WiFi.begin("YOUR_WIFI", "YOUR_WIFI_PASSWORD");', "  board.begin();");
  out.push(`  Serial.println(${wallet}address());`, "}", "", "void loop() {", "  board.loop();");

  for (const [i, r] of machine.rules.entries()) out.push(...listen(r, i + 1));
  const sensed = machine.rules.flatMap((r, i) => (r.when.event === "above" || r.when.event === "below" ? [{ when: r.when, i: i + 1 }] : []));
  if (sensed.length) {
    out.push("", "  // Looks at the sensors every 2 seconds. A rule runs once each time the line is crossed.", "  static uint32_t looked = 0;", "  if (millis() - looked > 2000) {", "    looked = millis();");
    for (const { when, i } of sensed) {
      const [now, back] = when.event === "above" ? [">", when.value - margin(when.value)] : ["<", when.value + margin(when.value)];
      out.push(`    static bool done${i} = false;`, `    float now${i} = read_${when.part}();`, `    if (!done${i} && now${i} ${now} ${when.value}) {`, `      done${i} = true;`, `      rule${i}();`, `    } else if (now${i} ${now === ">" ? "<" : ">"} ${back}) {`, `      done${i} = false;`, "    }");
    }
    out.push("  }");
  }
  if (orders.length) out.push("", ...orders.map((o) => `  if (order == ${o.i + 1}) rule${o.i + 1}();`), "  order = 0;");
  out.push("}", "");

  function listen(r: Rule, n: number): string[] {
    switch (r.when.event) {
      case "paid":
        return ["", `  static uint32_t asked${n} = 0;`, `  if (millis() - asked${n} > 3000) {`, `    asked${n} = millis();`, `    if (${wallet}waitForPayment(${text(r.when.amount)}, ${r.when.token ? text(r.when.token) : "nullptr"}, 0)) rule${n}();`, "  }"];
      case "pressed": {
        const p = part(r.when.part);
        if (!cable) return ["", `  if (seen_${p.id} > 0) {`, `    seen_${p.id}--;`, `    rule${n}();`, "  }"];
        return ["", `  static bool before${n} = false;`, `  bool now${n} = digitalRead(${pin(p)}) == ${p.kind === "button" ? "LOW" : "HIGH"};`, `  if (now${n} && !before${n}) rule${n}();`, `  before${n} = now${n};`];
      }
      case "every":
        return ["", `  static uint32_t last${n} = 0;`, `  if (millis() - last${n} > ${r.when.minutes} * 60000UL) {`, `    last${n} = millis();`, `    rule${n}();`, "  }"];
      default:
        return [];
    }
  }

  return {
    file: "board.ino",
    language: "arduino",
    code: out.join("\n"),
    replace: [...(cable ? [] : ["YOUR_WIFI", "YOUR_WIFI_PASSWORD"]), ...missingOf(names)],
  };
}

/** How far a reading has to come back before its rule can run again, so it does not flicker around the line. */
const margin = (value: number) => Math.max(1, Math.round(Math.abs(value) * 0.05));

// ------------------------------------------------------------------------------------------- Python

function python(machine: Machine): Program {
  const parts = wire(machine);
  const part = (id: string) => parts.find((p) => p.id === id)!;
  const names = addressNames(new Set());
  const rules = describeRules(machine);
  const CLASSES: Record<string, [string, string]> = {
    relay: ["OutputDevice", ""],
    light: ["LED", ""],
    buzzer: ["Buzzer", ""],
    servo: ["AngularServo", ", initial_angle=0, min_pulse_width=0.0005, max_pulse_width=0.0024"],
    button: ["Button", ", bounce_time=0.05"],
    door_sensor: ["Button", ", bounce_time=0.05"],
    coin_slot: ["Button", ""],
    motion: ["MotionSensor", ""],
    distance: ["DistanceSensor", ""],
  };
  const turn = (id: string, on: boolean) => (part(id).kind === "servo" ? `${id}_part.angle = ${on ? 90 : 0}` : `${id}_part.${on ? "on" : "off"}()`);
  const step = (s: Step): string[] => {
    const finish = (action: string) => [`board.wallet.wait(${action})`];
    const token = "token" in s && s.token ? `, token=${text(s.token)}` : "";
    switch (s.do) {
      case "turn_on":
        return s.seconds ? [turn(s.part, true), `time.sleep(${seconds(s.seconds)})`, turn(s.part, false)] : [turn(s.part, true)];
      case "turn_off":
        return [turn(s.part, false)];
      case "wait":
        return [`time.sleep(${seconds(s.seconds)})`];
      case "pay":
        return finish(`board.wallet.send(${names.constant(s.to, s.who)}, ${text(s.amount)}${token})`);
      case "call_contract":
        return finish(`board.wallet.call(${names.constant(s.contract, s.who)}, ${text(s.function)}, json.loads(${text(JSON.stringify(s.args))})${s.value ? `, value=${text(s.value)}` : ""})`);
      case "give_nft":
        return finish(`board.wallet.send_nft(${names.constant(s.collection, s.who)}, ${text(s.token_id)}, ${names.constant(s.to, "Who receives it")})`);
      case "record":
        return s.part ? [`board.record_event(${text(s.what)}, round(read_${s.part}(), 1), ${text(part(s.part).unit!)})`] : [`board.record_event(${text(s.what)}, 1, "times")`];
    }
  };
  const bodies = machine.rules.map((r, i) => ["", "", `def rule${i + 1}():`, `    # ${rules[i]!.when}`, ...r.then.flatMap(step).map((l) => `    ${l}`)]);
  const used = [...new Set(parts.map((p) => CLASSES[p.kind]![0]))].sort();
  const json = machine.rules.some((r) => r.then.some((s) => s.do === "call_contract"));

  const out = [
    ...header(machine, "#"),
    "",
    ...(json ? ["import json"] : []),
    "import time",
    "from collections import deque",
    "",
    ...(used.length ? [`from gpiozero import ${used.join(", ")}`] : []),
    "from electrorex import ElectrorexDevice",
    "",
    'board = ElectrorexDevice("{{SERVER}}",',
    '                         "{{ROUTE}}",',
    '                         "{{SECRET}}")',
    "",
  ];
  for (const p of parts) {
    const [name, extra] = CLASSES[p.kind]!;
    out.push(p.kind === "distance" ? `${p.id}_part = DistanceSensor(trigger=${p.pins[0]}, echo=${p.pins[1]}, max_distance=4)  # ${p.label}` : `${p.id}_part = ${name}(${p.pins[0]}${extra})  # ${p.label}`);
  }
  for (const a of names.all()) out.push(`${a.name} = ${text(a.address || MISSING)}  # ${a.who}`);
  for (const p of parts.filter((x) => x.kind === "distance")) out.push("", "", `def read_${p.id}():`, `    return ${p.id}_part.distance * 100`);
  out.push(...bodies.flat());

  out.push("", "", "todo = deque()  # rules waiting for their turn");
  machine.rules.forEach((r, i) => {
    if (r.when.event !== "pressed") return;
    const p = part(r.when.part);
    const event = p.kind === "motion" ? "when_motion" : p.kind === "door_sensor" ? "when_released" : "when_pressed";
    out.push(`${p.id}_part.${event} = lambda: todo.append(rule${i + 1})`);
  });
  out.push("done = set()", "last = {}", "", "", "def due(name, every):", '    """True once every so many seconds."""', "    if time.monotonic() - last.setdefault(name, time.monotonic()) < every:", "        return False", "    last[name] = time.monotonic()", "    return True", "", "", "def crossed(name, is_past, is_back):", '    """True once each time a reading goes past the line."""', "    if is_past and name not in done:", "        done.add(name)", "        return True", "    if is_back:", "        done.discard(name)", "    return False", "");
  out.push("", 'print("Wallet:", board.wallet.address)', "while True:", "    try:");
  machine.rules.forEach((r, i) => {
    const n = i + 1;
    const w = r.when;
    if (w.event === "paid") out.push(`        if due("paid", 3) and board.wallet.wait_for_payment(${text(w.amount)}${w.token ? `, token=${text(w.token)}` : ""}, timeout=0):`, `            todo.append(rule${n})`);
    if (w.event === "every") out.push(`        if due("rule${n}", ${w.minutes} * 60):`, `            todo.append(rule${n})`);
    if (w.event === "above" || w.event === "below") {
      const m = margin(w.value);
      const [past, back] = w.event === "above" ? [`> ${w.value}`, `< ${w.value - m}`] : [`< ${w.value}`, `> ${w.value + m}`];
      out.push(`        now = read_${w.part}()`, `        if crossed("rule${n}", now ${past}, now ${back}):`, `            todo.append(rule${n})`);
    }
  });
  const orders = machine.rules.flatMap((r, i) => (r.when.event === "order" ? [[r.when.name, i + 1] as const] : []));
  if (orders.length) {
    out.push('        order = board.poll_command() if due("orders", 3) else None', "        if order:", `            rule = {${orders.map(([name, n]) => `${text(name)}: rule${n}`).join(", ")}}.get(order["action"])`, '            board.ack(order["id"], "OK" if rule else "FAILED")', "            if rule:", "                todo.append(rule)");
  }
  out.push("        while todo:", "            todo.popleft()()", "    except Exception as error:  # a payment that failed, or no internet: tell it and go on", '        print("Problem:", error)', "    time.sleep(0.1)", "");

  return { file: "board.py", language: "python", code: out.join("\n"), replace: missingOf(names) };
}
