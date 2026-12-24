"use client";

import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { PageHead } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { LEGAL_UPDATED, type LegalDocument } from "@/lib/legal";

/** The terms or the privacy policy: plain sentences on stone, one section after another. */
export function LegalPage({ document }: { document: LegalDocument }) {
  const t = useT();
  return (
    <div className="slab-quiet on-stone min-h-dvh pb-16">
      <div className="shell-bar slate relative">
        <SiteHeader />
      </div>
      <main className="mx-auto max-w-3xl px-4 pt-12 sm:px-6">
        <PageHead title={t(document.title)}>{t(document.intro)}</PageHead>
        <p className="mb-6 text-[0.95rem] text-ink-soft">{t(LEGAL_UPDATED)}</p>
        <div className="slab-card divide-y divide-stone-line px-5 sm:px-8">
          {document.sections.map(({ heading, text }) => (
            <section key={heading} className="py-6">
              <h2 className="text-xl font-extrabold">{t(heading)}</h2>
              {text.map((paragraph) => (
                <p key={paragraph} className="mt-3 leading-relaxed text-ink-soft">
                  {t(paragraph)}
                </p>
              ))}
            </section>
          ))}
        </div>
        <nav aria-label={t("Legal")} className="mt-8 flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/terms" className="link">
            {t("Terms of use")}
          </Link>
          <Link href="/privacy" className="link">
            {t("Privacy policy")}
          </Link>
        </nav>
      </main>
    </div>
  );
}
