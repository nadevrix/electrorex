import type { MachineScene, Place } from "@/scene/machineScene";
import { translate, type Translate } from "./i18n";
import type { Machine, MachineView, Step, Trigger } from "./machine";
import type { RealBoard } from "./realBoard";

/** What each sensor reads: from, to, where it starts, and how far back it has to go before the rule can run again. */
export const RANGES: Record<string, { min: number; max: number; start: number }> = {
  temperature: { min: -10, max: 50, start: 22 },
  moisture: { min: 0, max: 100, start: 55 },
  brightness: { min: 0, max: 100, start: 60 },
  distance: { min: 2, max: 300, start: 150 },
};
/** Nobody wants to watch a pump for a minute. */
const LONGEST = 4;

export interface LogLine {
  id: number;
  text: string;
  tone: "event" | "step" | "money" | "bad";
  /** Its transaction, when it was real. */
  url?: string | null;
}
export interface SimulationState {
  balance: Record<string, number>;
  readings: Record<string, number>;
  log: LogLine[];
  busy: boolean;
  /** Waiting for someone to really pay. */
  charging: { amount: string; token: string } | null;
}

const coin = (token?: string) => (!token ? "ETH" : token.startsWith("0x") ? "tokens" : token.toUpperCase());
const amountText = (n: number) => String(Number(n.toFixed(6)));
const sleep = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));

/**
 * Follows the rules of a machine in the order its program does: one at a time, and it stops at a payment that fails.
 * Each line of its log is written in the language in use at that moment.
 */
export class Simulation {
  private balance: Record<string, number> = {};
  private readonly readings: Record<string, number> = {};
  private readonly crossed = new Set<number>();
  private log: LogLine[] = [];
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private lines = 0;
  private closed = false;
  private charging: SimulationState["charging"] = null;
  private real: RealBoard | null = null;

  constructor(
    private readonly view: MachineView,
    private readonly scene: () => MachineScene | null,
    private readonly changed: (state: SimulationState) => void
  ) {
    this.pretend();
    for (const p of view.parts) if (RANGES[p.kind]) this.readings[p.id] = RANGES[p.kind]!.start;
    // A rule whose line is crossed from the start waits for the next time.
    this.machine.rules.forEach((r, i) => this.isPast(r.when) && this.crossed.add(i));
  }

  private pretend() {
    this.balance = { ETH: 0.01 };
    for (const s of this.steps()) if (s.do === "pay" && s.token) this.balance[coin(s.token)] = Math.max(5, Number(s.amount) * 5);
  }
  private tokens(): string[] {
    const { rules } = this.machine;
    return [...new Set([...rules.flatMap((r) => (r.when.event === "paid" && r.when.token ? [r.when.token] : [])), ...this.steps().flatMap((s) => (s.do === "pay" && s.token ? [s.token] : []))])];
  }
  /** With a real board, money moves on Arbitrum. With null, it is a game again. */
  async setReal(board: RealBoard | null) {
    this.real = board;
    this.charging = null;
    this.log = [];
    if (board) {
      this.balance = {};
      await this.refresh();
    } else this.pretend();
    this.emit();
  }
  private async refresh() {
    const board = this.real;
    if (!board) return;
    const all = await Promise.all([undefined, ...this.tokens()].map(async (t) => [coin(t), await board.balance(t).catch(() => 0)] as const));
    if (this.real === board) this.balance = Object.fromEntries(all);
    this.emit();
  }

  private get machine(): Machine {
    return this.view.machine;
  }
  private steps(): Step[] {
    return this.machine.rules.flatMap((r) => r.then);
  }
  private label = (id: string) => this.view.parts.find((p) => p.id === id)?.label ?? id;

  state(): SimulationState {
    return { balance: { ...this.balance }, readings: { ...this.readings }, log: this.log, busy: this.pending > 0, charging: this.charging };
  }
  /** Tells the scene how the sensors are, once it has been drawn. */
  settle() {
    for (const [id, value] of Object.entries(this.readings)) this.scene()?.level(id, this.share(id, value));
  }
  close() {
    this.closed = true;
  }
  cancelCharge() {
    this.charging = null;
    this.emit();
  }

  private emit() {
    if (!this.closed) this.changed(this.state());
  }
  private say(text: string, tone: LogLine["tone"], url?: string | null) {
    this.log = [...this.log, { id: ++this.lines, text, tone, url }].slice(-30);
    this.emit();
  }
  private share(id: string, value: number) {
    const { min, max } = RANGES[this.view.parts.find((p) => p.id === id)!.kind]!;
    return (value - min) / (max - min);
  }
  private isPast(when: Trigger): boolean {
    if (when.event !== "above" && when.event !== "below") return false;
    const now = this.readings[when.part] ?? 0;
    return when.event === "above" ? now > when.value : now < when.value;
  }

  /** Something happens outside: someone pays, presses, or an hour goes by. */
  trigger(index: number) {
    const { when } = this.machine.rules[index]!;
    const scene = this.scene();
    if (when.event === "pressed") {
      scene?.hit(`part:${when.part}`, 1.1);
      setTimeout(() => this.scene()?.signal(when.part, true), 250);
    }
    this.enqueue(index);
  }
  /** Someone moves the slider of a sensor. */
  read(id: string, value: number) {
    this.readings[id] = value;
    this.scene()?.level(id, this.share(id, value));
    this.machine.rules.forEach((r, i) => {
      if ((r.when.event !== "above" && r.when.event !== "below") || r.when.part !== id) return;
      if (!this.isPast(r.when)) this.crossed.delete(i);
      else if (!this.crossed.has(i)) {
        this.crossed.add(i);
        this.scene()?.signal(id, true);
        this.enqueue(i);
      }
    });
    this.emit();
  }

  private enqueue(index: number) {
    this.pending++;
    this.emit();
    this.queue = this.queue.then(async () => {
      if (!this.closed) await this.run(index).catch(() => undefined);
      this.pending--;
      this.emit();
    });
  }

  private async run(index: number) {
    const { when, then } = this.machine.rules[index]!;
    if (when.event === "paid") {
      if (this.real) {
        const wanted = (this.charging = { amount: when.amount, token: coin(when.token) });
        this.say(translate("Waiting for {amount} {token}: send it to this wallet's address", { amount: when.amount, token: coin(when.token) }), "event");
        const paid = await this.real.waitForPayment(when.amount, when.token, () => this.closed || this.charging !== wanted).catch((err: Error) => (this.say(err.message, "bad"), false));
        if (this.charging === wanted) this.charging = null;
        this.emit();
        if (!paid) return;
      }
      this.say(translate("Someone pays {amount} {token}", { amount: when.amount, token: coin(when.token) }), "event");
      this.scene()?.hit("customer");
      await this.scene()?.fly("coin", "customer", "wallet");
      if (this.real) await this.refresh();
      else this.balance[coin(when.token)] = (this.balance[coin(when.token)] ?? 0) + Number(when.amount);
      this.scene()?.hit("wallet");
      this.say(translate("Its wallet has {amount} {token}", { amount: amountText(this.balance[coin(when.token)]!), token: coin(when.token) }), "money");
      await sleep(0.4);
    } else {
      this.say(this.view.rules[index]!.when, "event");
      await sleep(0.6);
    }
    for (const step of then) {
      if (this.closed || !(await this.step(step))) return;
    }
  }

  /** Returns false when the rest of the rule must not be done. */
  private async step(s: Step): Promise<boolean> {
    const scene = this.scene(), t = translate;
    switch (s.do) {
      case "turn_on": {
        scene?.signal(s.part, false);
        await sleep(0.45);
        this.scene()?.set(s.part, true);
        const shown = Math.min(s.seconds ?? 0, LONGEST);
        const part = this.label(s.part);
        this.say(!s.seconds ? t("{part}: on", { part }) : shown < s.seconds ? t("{part}: on for {seconds} s, shown as {shown} s", { part, seconds: s.seconds, shown: LONGEST }) : t("{part}: on for {seconds} s", { part, seconds: s.seconds }), "step");
        if (s.seconds) {
          await sleep(shown);
          this.scene()?.set(s.part, false);
        }
        return true;
      }
      case "turn_off":
        scene?.signal(s.part, false);
        await sleep(0.45);
        this.scene()?.set(s.part, false);
        this.say(t("{part}: off", { part: this.label(s.part) }), "step");
        return true;
      case "wait":
        this.say(t("Waits {seconds} s", { seconds: s.seconds }), "step");
        await sleep(Math.min(s.seconds, LONGEST));
        return true;
      case "pay":
      case "call_contract": {
        const token = s.do === "pay" ? coin(s.token) : "ETH", cost = Number((s.do === "pay" ? s.amount : s.value) ?? 0);
        const has = this.balance[token] ?? 0, to: Place = `payee:${s.who}`;
        // What it calls, in words: the name of the function, the contract and the ETH that goes with it.
        const call = s.do === "pay" ? null : { function: s.function.split("(")[0] ?? "", who: s.who, value: s.value ?? "" };
        if (this.real)
          return this.forReal(s, cost ? "coin" : "letter", "wallet", to, s.do === "pay" ? t("The board paid {amount} {token} to {who}", { amount: s.amount, token, who: s.who }) : t(cost ? "The board called {function} on {who} with {value} ETH" : "The board called {function} on {who}", call!));
        if (cost > has) {
          this.say(t("Not enough {token} in its wallet: {who} is not paid, and the remaining steps are skipped", { token, who: s.who }), "bad");
          return false;
        }
        await scene?.fly(cost ? "coin" : "letter", "wallet", to);
        this.scene()?.hit(to);
        this.balance[token] = has - cost;
        this.say(s.do === "pay" ? t("The board pays {amount} {token} to {who}", { amount: s.amount, token, who: s.who }) : t(cost ? "The board calls {function} on {who} with {value} ETH" : "The board calls {function} on {who}", call!), "money");
        await sleep(0.4);
        return true;
      }
      case "give_nft":
        if (this.real) return this.forReal(s, "ticket", "wallet", "customer", t("The board gave NFT {id} from {who}", { id: s.token_id, who: s.who }));
        await scene?.fly("ticket", "wallet", "customer");
        this.scene()?.hit("customer");
        this.say(t("The board gives NFT {id} from {who}", { id: s.token_id, who: s.who }), "money");
        return true;
      case "record": {
        const unit = this.view.parts.find((p) => p.id === s.part)?.unit ?? "", value = amountText(this.readings[s.part ?? ""] ?? 0);
        const text = s.part ? t("Recorded on Arbitrum: {part}, {value} {unit}", { part: this.label(s.part), value, unit }) : t("Recorded on Arbitrum: {what}", { what: s.what });
        if (this.real) return this.forReal(s, "letter", "board", "chain", text, s.part ? { value, unit } : undefined);
        await scene?.fly("letter", "board", "chain");
        this.scene()?.hit("chain", 1.6);
        this.say(text, "money");
        return true;
      }
    }
  }

  /** The same step, on Arbitrum. What flies goes out when it is confirmed, never before. */
  private async forReal(s: Step, cargo: "coin" | "ticket" | "letter", from: Place, to: Place, text: string, reading?: { value: string; unit: string }): Promise<boolean> {
    this.say(translate("Sending it to Arbitrum…"), "step");
    try {
      const { url } = await this.real!.act(s, reading);
      await this.scene()?.fly(cargo, from, to);
      this.scene()?.hit(to, 1.6);
      this.say(text, "money", url);
      await this.refresh();
      return true;
    } catch (err) {
      this.say(`${(err as Error).message}. ${translate("The remaining steps are skipped")}`.replace(/\.\. /, ". "), "bad");
      return false;
    }
  }
}

/** What someone can do to a machine from outside, in words. With `charge`, a payment is asked for and not made. */
export function triggerLabel(view: MachineView, index: number, t: Translate = translate, charge = false): string | null {
  const { when } = view.machine.rules[index]!;
  switch (when.event) {
    case "paid": return t(charge ? "Charge {amount} {token}" : "Pay {amount} {token}", { amount: when.amount, token: coin(when.token) });
    case "every": return when.minutes === 1 ? t("Let a minute go by") : t("Let {minutes} minutes go by", { minutes: when.minutes });
    case "order": return t("Send the order {name}", { name: when.name });
    case "pressed": {
      const p = view.parts.find((x) => x.id === when.part)!;
      return { coin_slot: t("Insert a coin"), motion: t("Walk past {part}", { part: p.label }), door_sensor: t("Open {part}", { part: p.label }) }[p.kind] ?? t("Press {part}", { part: p.label });
    }
    default: return null;
  }
}
