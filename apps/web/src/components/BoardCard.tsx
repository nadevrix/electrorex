"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Thing } from "@/components/Thing";
import { BoardState } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { boardThing } from "@/lib/art";
import { chipLabel, formatAmount, shortHex } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { BoardInProject, Wallet } from "@/lib/types";

export const isEmpty = (w: Wallet) => w.balance_wei === "0" && w.tokens.every((t) => t.balance_raw === "0");

/** One board: what it looks like, whether it is alive, and what its wallet holds. */
export function BoardCard({ board }: { board: BoardInProject }) {
  const t = useT();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  useEffect(() => {
    apiFetch<Wallet>(`/v1/devices/${board.id}/wallet`).then(setWallet, () => undefined);
  }, [board.id]);

  const next = !board.is_active ? null : !board.last_seen_at ? t("Next: connect it") : wallet && isEmpty(wallet) ? t("Next: load its wallet") : null;

  return (
    <li className="slab-card idea flex min-w-0 flex-col p-5">
      <Thing name={boardThing(board.chip_type)} alt={chipLabel(board.chip_type, t)} width={240} className="mx-auto h-28 w-auto max-w-[80%]" />
      <h3 className="mt-3 break-words text-xl font-extrabold leading-tight">
        <Link href={`/dashboard/board?id=${board.id}`} className="after:absolute after:inset-0 after:rounded-[14px]">
          {board.name}
        </Link>
      </h3>
      <p className="mt-1 text-[0.95rem]">
        <BoardState board={board} />
      </p>
      <div className="amber-card mt-4 flex items-center gap-3 rounded-xl px-4 py-3">
        <Thing name="wallet" width={48} className="h-10 w-12 flex-none" />
        <div className="min-w-0">
          <p className="text-xl font-extrabold leading-tight">{wallet ? `${formatAmount(wallet.balance)} ${wallet.symbol}` : "…"}</p>
          <p className="mt-0.5 font-mono text-[0.8rem]">{shortHex(board.device_wallet, 8, 6)}</p>
        </div>
      </div>
      {next && (
        <p className="mt-4 inline-flex items-center gap-1.5 font-bold text-resin">
          {next} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </p>
      )}
    </li>
  );
}
