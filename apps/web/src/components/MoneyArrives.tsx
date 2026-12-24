"use client";

import { useEffect, useRef, useState } from "react";
import { LiveThing } from "@/components/LiveThing";
import { formatAmount } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useMotion } from "@/lib/motion";

/** Says it when the balance goes up while someone is looking, with a coin that falls into the wallet. */
export function MoneyArrives({ balance, symbol }: { balance: string; symbol: string }) {
  const last = useRef(balance);
  const [came, setCame] = useState<{ id: number; amount: string } | null>(null);
  const motion = useMotion();
  const t = useT();

  useEffect(() => {
    const more = Number(balance) - Number(last.current);
    last.current = balance;
    if (more <= 0) return;
    const id = Date.now();
    setCame({ id, amount: formatAmount(more.toFixed(9)) });
    const t = setTimeout(() => setCame((c) => (c?.id === id ? null : c)), 6000);
    return () => clearTimeout(t);
  }, [balance]);

  return (
    <div role="status" className="pointer-events-none absolute inset-0">
      {came && (
        <div key={came.id} className="money absolute left-1/2 top-4 flex items-center gap-2 rounded-full bg-amber-ink px-4 py-2 font-extrabold text-amber-light">
          <LiveThing name="coin" playing={motion} width={40} className="h-9" />
          {t("{amount} {symbol} arrived", { amount: came.amount, symbol })}
        </div>
      )}
    </div>
  );
}
