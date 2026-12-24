"use client";

import { useState } from "react";
import Link from "next/link";
import { ConnectSteps, Recipes } from "@/components/CodeGuide";
import { Thing } from "@/components/Thing";
import { Panel } from "@/components/ui";
import { boardThing } from "@/lib/art";
import { useGatewayDisplayUrl } from "@/lib/api";
import { BOARD_KINDS, type BoardKind } from "@/lib/snippets";

/** The code for each board, without an account: with example names instead of real secrets. */
export function CodePage({ signedIn }: { signedIn: boolean }) {
  const [kind, setKind] = useState<BoardKind>("ESP32");
  const gatewayUrl = useGatewayDisplayUrl();
  return (
    <div className="space-y-6">
      <div role="group" aria-label="Board" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {BOARD_KINDS.map((k) => (
          <button key={k.id} type="button" className="slab-card idea last:odd:col-span-2 sm:last:odd:col-span-1 border-2 border-transparent p-3 text-lg font-extrabold aria-pressed:border-amber aria-pressed:bg-[#fff1d0]" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
            <Thing name={boardThing(k.id)} width={200} eager className="mx-auto mb-2 h-20 w-auto max-w-[85%]" />
            {k.id === "OTHER" ? "Anything else" : k.name}
          </button>
        ))}
      </div>
      <Panel title="What it can do" intro="One example for each thing. Copy what you need into your program.">
        <Recipes kind={kind} />
      </Panel>
      <Panel
        title="How to connect"
        intro={
          <>
            When you{" "}
            <Link href={signedIn ? "/dashboard/boards/new" : "/register"} className="link">
              {signedIn ? "add a board" : "create an account and add a board"}
            </Link>
            , you get these steps with its route and secret already written.
          </>
        }
      >
        <ConnectSteps kind={kind} credentials={{ gatewayUrl, route: "you/my-project/my-board", secret: "sec_live_...", projectKey: "srv_live_...", sample: true }} />
      </Panel>
    </div>
  );
}
