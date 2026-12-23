"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Download, MessageCircle } from "lucide-react";
import { useRex } from "@/components/assistant/Rex";
import { CodeBlock } from "@/components/CodeBlock";
import { MachineIdeas } from "@/components/MachineIdeas";
import { MachineStage } from "@/components/MachineStage";
import { Rules } from "@/components/MachineView";
import { Field, Loading, Notice, Panel } from "@/components/ui";
import { apiFetch, useGatewayDisplayUrl } from "@/lib/api";
import { networkName } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import type { Machine, MachineView } from "@/lib/machine";
import type { Board } from "@/lib/types";

const FIELD = { to: "Address of", contract: "Contract of", collection: "NFT contract of" } as const;

/** The addresses that only the person knows. */
function Missing({ view, onSave }: { view: MachineView; onSave: (machine: Machine) => Promise<void> }) {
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
    <Panel art="wallet" title="Who does it pay?" intro="Write the addresses, and they go into the program. Without them it pays nobody.">
      <form onSubmit={submit} className="space-y-4">
        {asked.map(([key, m]) => (
          <Field key={key} id={`missing-${key}`} label={`${FIELD[m.field]} ${m.who}`}>
            <input
              id={`missing-${key}`}
              className="field font-mono"
              placeholder="0x…"
              pattern="\s*0x[0-9a-fA-F]{40}\s*"
              title="0x and 40 characters more"
              autoComplete="off"
              spellCheck={false}
              value={values[key] ?? ""}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
            />
          </Field>
        ))}
        {error && <Notice tone="bad">{error}</Notice>}
        <button type="submit" className="btn btn-amber" disabled={busy || !Object.values(values).some((v) => v.trim())}>
          {busy ? "Saving…" : "Put them in the program"}
        </button>
      </form>
    </Panel>
  );
}

const SWATCH: Record<string, string> = { red: "#d23b22", black: "#1d2221", yellow: "#f2c230", green: "#2ca866", blue: "#2f7fd6", orange: "#f08a24", white: "#ffffff", violet: "#8a55c8", brown: "#7a4a26" };

function Wires({ parts }: { parts: MachineView["parts"] }) {
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {parts.map((p) => (
        <li key={p.id} className="min-w-0 rounded-xl border border-stone-line bg-[#fbf9ef] p-4">
          <h3 className="font-extrabold">{p.label}</h3>
          <p className="text-[0.95rem] leading-snug text-ink-soft">{p.buy}</p>
          <ul className="mt-3 space-y-1.5">
            {p.wires.map((w) => (
              <li key={w.from} className="grid grid-cols-[1.1rem_1fr_auto] items-center gap-2.5 text-[0.95rem]">
                <span className="h-3 w-full rounded-full border border-black/25" style={{ background: SWATCH[w.color] }} title={`${w.color} wire`} />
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
  const gatewayUrl = useGatewayDisplayUrl();
  const { data, error, reload } = useLoad(() => apiFetch<{ view: MachineView | null }>(`/v1/devices/${board.id}/machine`));

  const save = async (machine: Machine) => {
    await apiFetch(`/v1/devices/${board.id}/machine`, { method: "POST", body: JSON.stringify(machine) });
    await reload();
  };
  const view = data?.view;
  const code = useMemo(
    () => view?.program.code.replaceAll("{{SERVER}}", gatewayUrl).replaceAll("{{ROUTE}}", board.route).replaceAll("{{SECRET}}", secret) ?? "",
    [view, gatewayUrl, board.route, secret]
  );

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <Loading what="its machine" />;
  if (!view) {
    return board.chip_type === "OTHER" ? (
      <Notice>Machines are made for the ESP32, the ESP8266, the Arduino and the Raspberry Pi. This board works with the code of the Connect tab.</Notice>
    ) : (
      <Panel title={`What should ${board.name} do?`} intro="Choose one to start. You see it working before you buy anything, and you can change everything later.">
        <MachineIdeas onPick={save} />
      </Panel>
    );
  }

  const { program } = view;
  return (
    <div className="space-y-6">
      <MachineStage view={view} board={{ route: board.route, secret, address: board.device_wallet, network: networkName(board.chain) }} />
      <p className="text-ink-soft">This shows the rules, not the chip: with a real board, check the wires before you turn it on.</p>
      <Panel title="What it does">
        <Rules rules={view.rules} />
        {available && (
          <button type="button" className="btn btn-stone mt-5" onClick={() => ask()}>
            <MessageCircle className="h-5 w-5" aria-hidden="true" /> Change it with Rex
          </button>
        )}
      </Panel>
      {view.missing.length > 0 && <Missing key={JSON.stringify(view.missing)} view={view} onSave={save} />}
      <Panel art="usb" title="Connect the parts" intro="What to buy, and where each wire goes. The colours are the ones of the scene.">
        <Wires parts={view.parts} />
      </Panel>
      <Panel art="key" title="Its program" intro="It has the key of this board inside, so do not publish it. The marked words are yours to change.">
        <CodeBlock code={code} file={program.file} replace={program.replace} />
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" className="btn btn-amber" onClick={() => download(program.file, code)}>
            <Download className="h-5 w-5" aria-hidden="true" /> Download {program.file}
          </button>
          <button type="button" className="btn btn-stone" onClick={onConnect}>
            How to upload it
          </button>
        </div>
        {board.chip_type === "ARDUINO" && <p className="mt-4 leading-relaxed text-ink-soft">An Arduino talks to Arbitrum through a Wi-Fi module, and that one has the key: its program is in the Connect tab.</p>}
      </Panel>
    </div>
  );
}
