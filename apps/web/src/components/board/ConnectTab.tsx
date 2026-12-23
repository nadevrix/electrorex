"use client";

import Link from "next/link";
import { ConnectSteps, Recipes } from "@/components/CodeGuide";
import { CopyLine, Notice, Panel } from "@/components/ui";
import { useGatewayDisplayUrl } from "@/lib/api";
import { boardThing } from "@/lib/art";
import { toBoardKind } from "@/lib/snippets";
import type { Board } from "@/lib/types";

export function ConnectTab({ board, secret, projectKey }: { board: Board; secret: string; projectKey: string }) {
  const gatewayUrl = useGatewayDisplayUrl();
  const kind = toBoardKind(board.chip_type);
  const local = /\/\/(localhost|127\.)/.test(gatewayUrl);

  return (
    <div className="space-y-6">
      {board.is_online || board.last_seen_at ? (
        <Notice tone="good">
          {board.is_online ? "This board is connected." : "This board has connected before."} You can{" "}
          <Link href={`/dashboard/board?id=${board.id}&tab=wallet`} className="link">
            see its wallet
          </Link>{" "}
          or give it more to do with the examples below.
        </Notice>
      ) : (
        <Notice>Waiting for the board. Follow these steps, and this page will tell you when it connects.</Notice>
      )}
      {board.has_machine && (
        <Notice>
          The program of this board is already written, in{" "}
          <Link href={`/dashboard/board?id=${board.id}&tab=machine`} className="link">
            Machine
          </Link>
          . Follow these steps to upload it, with that program instead of the example.
        </Notice>
      )}
      <Panel art="key" title="The key of this board" intro="With these three, a device controls this wallet, and only this one. The secret works like a password: do not show it or publish it.">
        <dl className="grid gap-4">
          {[
            ["Server", gatewayUrl],
            ["Board", board.route],
            ["Secret", secret],
          ].map(([name, value]) => (
            <div key={name} className="grid min-w-0 gap-1.5 sm:grid-cols-[5rem_1fr] sm:items-center">
              <dt className="font-semibold">{name}</dt>
              <dd className="min-w-0">
                <CopyLine value={value!} what={name!.toLowerCase()} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-ink-soft">
          Did it leak?{" "}
          <Link href={`/dashboard/board?id=${board.id}&tab=settings`} className="link">
            Replace the secret in Settings
          </Link>
          . The wallet and its money stay the same.
        </p>
      </Panel>
      <Panel art={boardThing(kind)} title="Connect it" intro="Follow the steps in order. The code already has the data of this board.">
        {local && kind !== "RASPBERRY_PI" && kind !== "OTHER" && (
          <div className="mb-6">
            <Notice>
              This server runs on your computer, and a board cannot reach “localhost”. In the code, change it to the address of your computer
              on the Wi-Fi, such as http://192.168.1.20:4000.
            </Notice>
          </div>
        )}
        <ConnectSteps kind={kind} credentials={{ gatewayUrl, route: board.route, secret, projectKey }} />
      </Panel>
      <Panel art="battery" title="Give it something to do" intro="Copy what you need into your program.">
        <Recipes kind={kind} />
      </Panel>
    </div>
  );
}
