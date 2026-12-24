"use client";

import Link from "next/link";
import { ConnectSteps, Recipes } from "@/components/CodeGuide";
import { CopyLine, Notice, Panel } from "@/components/ui";
import { useGatewayDisplayUrl } from "@/lib/api";
import { boardThing } from "@/lib/art";
import { T, useT } from "@/lib/i18n";
import { toBoardKind } from "@/lib/snippets";
import type { Board } from "@/lib/types";

export function ConnectTab({ board, secret, projectKey }: { board: Board; secret: string; projectKey: string }) {
  const gatewayUrl = useGatewayDisplayUrl();
  const t = useT();
  const kind = toBoardKind(board.chip_type);
  const local = /\/\/(localhost|127\.)/.test(gatewayUrl);

  return (
    <div className="space-y-6">
      {board.is_online || board.last_seen_at ? (
        <Notice tone="good">
          {board.is_online ? t("This board is connected.") : t("This board has connected before.")}{" "}
          <T values={{ a: <Link href={`/dashboard/board?id=${board.id}&tab=wallet`} className="link" /> }}>{"You can <a>see its wallet</a> or give it more to do with the examples below."}</T>
        </Notice>
      ) : (
        <Notice>{t("Waiting for the board. Follow these steps, and this page will tell you when it connects.")}</Notice>
      )}
      {board.has_machine && (
        <Notice>
          <T values={{ a: <Link href={`/dashboard/board?id=${board.id}&tab=machine`} className="link" /> }}>
            {"This board's code is already written, in <a>Machine</a>. Follow these steps to upload it, using that code instead of the example."}
          </T>
        </Notice>
      )}
      <Panel art="key" title={t("This board's key")} intro={t("With these three values, a device controls this wallet, and only this one. The secret works like a password: do not share or publish it.")}>
        <dl className="grid gap-4">
          {[
            [t("Server"), gatewayUrl],
            [t("Board"), board.route],
            [t("Secret"), secret],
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
          <T values={{ a: <Link href={`/dashboard/board?id=${board.id}&tab=settings`} className="link" /> }}>
            {"Did it leak? <a>Replace the secret in Settings</a>. The wallet and its money stay the same."}
          </T>
        </p>
      </Panel>
      <Panel art={boardThing(kind)} title={t("Connect it")} intro={t("Follow the steps in order. The code already has this board's details filled in.")}>
        {local && kind !== "RASPBERRY_PI" && kind !== "OTHER" && (
          <div className="mb-6">
            <Notice>
              {t("This server runs on your computer, and a board cannot reach “localhost”. In the code, change it to your computer's address on your Wi-Fi network, such as http://192.168.1.20:4000.")}
            </Notice>
          </div>
        )}
        <ConnectSteps kind={kind} credentials={{ gatewayUrl, route: board.route, secret, projectKey }} />
      </Panel>
      <Panel art="battery" title={t("Give it something to do")} intro={t("Copy what you need into your code.")}>
        <Recipes kind={kind} />
      </Panel>
    </div>
  );
}
