"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { Download, History, MessageCircle } from "lucide-react";
import { useRex } from "@/components/assistant/Rex";
import { CodeBlock } from "@/components/CodeBlock";
import { MachineIdeas } from "@/components/MachineIdeas";
import { MachineStage } from "@/components/MachineStage";
import { MachinePreview, Rules } from "@/components/MachineView";
import { Field, Loading, Notice, Panel } from "@/components/ui";
import { apiFetch, useGatewayDisplayUrl } from "@/lib/api";
import { formatDateTime, networkName } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { EarlierMachine, Machine, MachineView } from "@/lib/machine";
import type { Board } from "@/lib/types";

const FIELD = { to: "Address for {who}", contract: "Contract for {who}", collection: "NFT contract for {who}" } as const;

/** The addresses that only the person knows. */
function Missing({ view, onSave }: { view: MachineView; onSave: (machine: Machine) => Promise<void> }) {
  const t = useT();
  const [values, setValues] = useState<Record<string, string>>({});
  const { busy, error, run } = useAction();
  // The same shop in two rules is asked for once.
  const asked = [...new Map(view.missing.map((m) => [`${m.field} ${m.who}`, m])).entries()];
  function submit(e: FormEvent) {
    e.preventDefault();
    const machine = structuredClone(view.machine);
    for (const m of view.missing) {
      const value = values[`${m.field} ${m.who}`]?.trim();
      if (value) (machine.rules[m.rule]!.then[m.step] as unknown as Record<string, string>)[m.field] = value;
    }
    void run(() => onSave(machine));
  }
  return (
    <Panel art="wallet" title={t("Who does it pay?")} intro={t("Enter the addresses and they go into the code. Without them it pays no one.")}>
      <form onSubmit={submit} className="space-y-4">
        {asked.map(([key, m]) => (
          <Field key={key} id={`missing-${key}`} label={t(FIELD[m.field], { who: m.who })}>
            <input
              id={`missing-${key}`}
              className="field font-mono"
              placeholder="0x…"
              pattern="\s*0x[0-9a-fA-F]{40}\s*"
              title={t("0x followed by 40 characters")}
              autoComplete="off"
              spellCheck={false}
              value={values[key] ?? ""}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
            />
          </Field>
        ))}
        {error && <Notice tone="bad">{error}</Notice>}
        <button type="submit" className="btn btn-amber" disabled={busy || !Object.values(values).some((v) => v.trim())}>
          {busy ? t("Saving…") : t("Add them to the code")}
        </button>
      </form>
    </Panel>
  );
}

/** What the board did before: to look at it, and to go back. */
function Earlier({ machines, onBack }: { machines: EarlierMachine[]; onBack: (machine: Machine) => Promise<void> }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <Panel title={t("Go back to an earlier machine")} intro={t("Every machine this board ran before is kept here. Look first: nothing changes until you choose one.")}>
      <ul className="space-y-4">
        {machines.map((v) => (
          <li key={v.id} className="min-w-0 rounded-xl border border-stone-line bg-[#fbf9ef] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 break-words font-extrabold">{v.machine.title}</h3>
              <p className="text-[0.92rem] text-ink-soft">{t("Since {date}", { date: formatDateTime(v.since) })}</p>
            </div>
            {open === v.id ? <div className="mt-4"><MachinePreview machine={v.machine} /></div> : <Rules rules={v.rules} className="mt-2 text-[0.97rem]" />}
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button type="button" className="btn btn-amber btn-sm" disabled={busy} onClick={() => void run(() => onBack(v.machine))}>
                <History className="h-4 w-4" aria-hidden="true" /> {t("Go back to this one")}
              </button>
              <button type="button" className="btn btn-stone btn-sm" onClick={() => setOpen(open === v.id ? null : v.id)}>
                {open === v.id ? t("Close") : t("See it working")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error && (
        <div className="mt-4">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
    </Panel>
  );
}

const SWATCH: Record<string, string> = { red: "#d23b22", black: "#1d2221", yellow: "#f2c230", green: "#2ca866", blue: "#2f7fd6", orange: "#f08a24", white: "#ffffff", violet: "#8a55c8", brown: "#7a4a26" };

function Wires({ parts }: { parts: MachineView["parts"] }) {
  const t = useT();
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {parts.map((p) => (
        <li key={p.id} className="min-w-0 rounded-xl border border-stone-line bg-[#fbf9ef] p-4">
          <h3 className="font-extrabold">{p.label}</h3>
          <p className="text-[0.95rem] leading-snug text-ink-soft">{p.buy}</p>
          <ul className="mt-3 space-y-1.5">
            {p.wires.map((w) => (
              <li key={w.from} className="grid grid-cols-[1.1rem_1fr_auto] items-center gap-2.5 text-[0.95rem]">
                <span className="h-3 w-full rounded-full border border-black/25" style={{ background: SWATCH[w.color] }} title={t("{color} wire", { color: t(w.color) })} />
                <span className="min-w-0 leading-snug">{w.from}</span>
                <b className="font-bold">{w.to}</b>
              </li>
            ))}
          </ul>
          {p.note && <p className="mt-3 text-[0.92rem] leading-snug text-ink-soft">{p.note}</p>}
        </li>
      ))}
    </ul>
  );
}

function download(name: string, code: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** What this board does: it works on the screen, and below is everything needed to build it. */
export function MachineTab({ board, secret, onConnect }: { board: Board; secret: string; onConnect: () => void }) {
  const { available, ask } = useRex();
  const t = useT();
  const gatewayUrl = useGatewayDisplayUrl();
  const { data, error, reload } = useLoad(() => apiFetch<{ view: MachineView | null; earlier: EarlierMachine[] }>(`/v1/devices/${board.id}/machine`));

  const save = async (machine: Machine) => {
    await apiFetch(`/v1/devices/${board.id}/machine`, { method: "POST", body: JSON.stringify(machine) });
    await reload();
  };
  const [backTo, setBackTo] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const goBack = async (machine: Machine) => {
    await save(machine);
    setBackTo(machine.title);
    top.current?.scrollIntoView({ block: "start" });
  };
  const view = data?.view;
  const code = useMemo(
    () => view?.program.code.replaceAll("{{SERVER}}", gatewayUrl).replaceAll("{{ROUTE}}", board.route).replaceAll("{{SECRET}}", secret) ?? "",
    [view, gatewayUrl, board.route, secret]
  );

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <Loading what={t("its machine")} />;
  if (!view) {
    return board.chip_type === "OTHER" ? (
      <Notice>{t("Machines are available for ESP32, ESP8266, Arduino and Raspberry Pi. This board works with the code in the Connect tab.")}</Notice>
    ) : (
      <Panel title={t("What should {board} do?", { board: board.name })} intro={t("Choose one to start. You can watch it work before you buy anything, and you can change everything later.")}>
        <MachineIdeas onPick={save} />
      </Panel>
    );
  }

  const { program } = view;
  return (
    <div ref={top} className="scroll-mt-6 space-y-6">
      {backTo === view.machine.title && <Notice tone="good">{t("This board is “{name}” again. If you have already built it, upload its code again too.", { name: backTo })}</Notice>}
      <MachineStage view={view} board={{ route: board.route, secret, address: board.device_wallet, network: networkName(board.chain, t) }} />
      <p className="text-ink-soft">{t("This simulates the rules, not the chip: on a real board, check the wiring before you power it on.")}</p>
      <Panel title={t("What it does")}>
        <Rules rules={view.rules} />
        {available && (
          <button type="button" className="btn btn-stone mt-5" onClick={() => ask()}>
            <MessageCircle className="h-5 w-5" aria-hidden="true" /> {t("Change it with Rex")}
          </button>
        )}
      </Panel>
      {data.earlier.length > 0 && <Earlier machines={data.earlier} onBack={goBack} />}
      {view.missing.length > 0 && <Missing key={JSON.stringify(view.missing)} view={view} onSave={save} />}
      <Panel art="usb" title={t("Connect the parts")} intro={t("What to buy, and where each wire goes. The colors match the scene above.")}>
        <Wires parts={view.parts} />
      </Panel>
      <Panel art="key" title={t("Its code")} intro={t("It contains this board's key, so do not publish it. The highlighted words are yours to change.")}>
        <CodeBlock code={code} file={program.file} replace={program.replace} />
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" className="btn btn-amber" onClick={() => download(program.file, code)}>
            <Download className="h-5 w-5" aria-hidden="true" /> {t("Download {file}", { file: program.file })}
          </button>
          <button type="button" className="btn btn-stone" onClick={onConnect}>
            {t("How to upload it")}
          </button>
        </div>
        {board.chip_type === "ARDUINO" && <p className="mt-4 leading-relaxed text-ink-soft">{t("An Arduino reaches Arbitrum through a Wi-Fi module, and the module holds the key: its code is in the Connect tab.")}</p>}
      </Panel>
    </div>
  );
}
