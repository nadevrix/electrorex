import Link from "next/link";
import { Check } from "lucide-react";
import { OnceThing } from "@/components/OnceThing";
import { T } from "@/lib/i18n";
import type { ThingName } from "@/lib/art";

export interface JourneyStep {
  thing: ThingName;
  title: string;
  body: string;
  done?: boolean;
  href?: string;
}

/** Where the person is, in pictures: what is done, what comes now and what comes after. */
export function Journey({ steps, label }: { steps: JourneyStep[]; label: string }) {
  const now = steps.findIndex((s) => !s.done);
  return (
    <ol aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} aria-current={i === now ? "step" : undefined} className="journey-step">
          <span className={`journey-mark ${s.done ? "journey-done" : ""}`}>
            {s.done ? <Check className="h-4 w-4" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
            {s.done && <span className="sr-only"><T>Done:</T></span>}
          </span>
          <OnceThing name={s.thing} width={150} className="journey-thing h-20 max-w-[85%] sm:h-24" />
          <p className="mt-3 font-extrabold leading-tight">
            {s.href ? (
              <Link href={s.href} className="after:absolute after:inset-0 after:rounded-[14px]">
                {s.title}
              </Link>
            ) : (
              s.title
            )}
          </p>
          <p className="mt-1 text-[0.92rem] leading-snug text-ink-soft">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}
