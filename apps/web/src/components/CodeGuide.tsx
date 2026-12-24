"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { CodeBlock } from "@/components/CodeBlock";
import { Thing } from "@/components/Thing";
import { GATEWAY_URL } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ARDUINO_WAYS, connectSteps, RECIPES, recipeLanguage, type ArduinoWay, type BoardKind, type Credentials, type GuideStep } from "@/lib/snippets";

/** The numbered steps that put a board online. */
export function ConnectSteps({ kind, credentials }: { kind: BoardKind; credentials: Credentials }) {
  const [way, setWay] = useState<ArduinoWay>("module");
  const t = useT();
  return (
    <>
      {kind === "ARDUINO" && (
        <fieldset className="mb-8">
          <legend className="mb-1.5 font-semibold">{t("How will it reach the internet?")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {ARDUINO_WAYS.map((w) => (
              <label key={w.id} className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-stone-line bg-[#fbf9ef] px-4 py-3 has-checked:border-amber has-checked:bg-[#fff1d0]">
                <input type="radio" name="arduino-way" checked={way === w.id} onChange={() => setWay(w.id)} className="h-5 w-5 flex-none accent-resin" />
                <Thing name={w.id === "usb" ? "usb" : "esp8266"} width={64} className="h-12 w-16 flex-none" />
                <span className="min-w-0">
                  <span className="block font-bold">{t(w.name)}</span>
                  <span className="block text-[0.92rem] leading-snug text-ink-soft">{t(w.note)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Steps steps={connectSteps(kind, credentials, way, t)} />
    </>
  );
}

function Steps({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="space-y-8">
      {steps.map((step, i) => (
        <li key={step.title} className="flex min-w-0 gap-4 sm:gap-5">
          <span className="display w-7 flex-none text-3xl leading-none text-resin" aria-hidden="true">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <h3 className="text-lg font-extrabold">{step.title}</h3>
              <p className="mt-1 max-w-2xl leading-relaxed text-ink-soft">{step.body}</p>
            </div>
            {step.link && (
              <a href={`${GATEWAY_URL}${step.link.href}`} className="btn btn-stone btn-sm" download>
                <Download className="h-4 w-4" aria-hidden="true" /> {step.link.label}
              </a>
            )}
            {step.code && <CodeBlock code={step.code} file={step.file} replace={step.replace} />}
            {step.wires && <Wires rows={step.wires} />}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Wires({ rows: [head, ...rows] }: { rows: Array<[string, string]> }) {
  return (
    <table className="w-full max-w-xl border-collapse text-left">
      <thead>
        <tr className="border-b-2 border-stone-line">
          {head!.map((name) => (
            <th key={name} scope="col" className="py-2 pr-4 font-bold">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([from, to]) => (
          <tr key={from} className="border-b border-stone-line">
            <td className="py-2 pr-4">{from}</td>
            <td className="py-2 pr-4">{to}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One example for each thing the wallet can do. */
export function Recipes({ kind }: { kind: BoardKind }) {
  const { id, name } = recipeLanguage(kind);
  const t = useT();
  // The messages of the "http" examples have sentences between them: those are looked up line by line.
  const code = (text: string) => (id === "http" ? text.split("\n").map((line) => t(line)).join("\n") : text);
  return (
    <ul className="grid gap-x-6 gap-y-8 lg:grid-cols-2">
      {RECIPES.map((r) => (
        <li key={r.title} className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center gap-4">
            <Thing name={r.thing} width={72} className="h-16 w-[4.5rem] flex-none" />
            <div className="min-w-0">
              <h3 className="text-lg font-extrabold">{t(r.title)}</h3>
              <p className="mt-0.5 leading-snug text-ink-soft">{t(r.body)}</p>
            </div>
          </div>
          <CodeBlock code={code(r.code[id])} file={t(name)} />
        </li>
      ))}
    </ul>
  );
}
