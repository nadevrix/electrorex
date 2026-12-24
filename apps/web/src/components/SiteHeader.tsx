"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { getToken } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** Header of the public pages. It sits on the scenery, without a bar of its own. */
export function SiteHeader() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(Boolean(getToken())), []);
  const t = useT();

  return (
    <header className="relative z-20 mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-4 sm:px-8 sm:py-6">
      {/* The logo never shrinks. On a narrow phone the language and the button go to a line of their own, at the right. */}
      <Link href="/" aria-label={t("Electrorex, home")} className="flex-none">
        <img src="/assets/logo.svg" alt="" width={991} height={242} className="logo h-11 w-auto sm:h-[3.75rem]" />
      </Link>
      <nav aria-label={t("Main")} className="ml-auto flex flex-none items-center gap-1 text-[0.95rem] font-semibold text-bone sm:gap-2">
        <Link href="/#how" className="hidden min-h-11 items-center px-3 hover:text-amber-light md:inline-flex">
          {t("How it works")}
        </Link>
        <Link href="/sdk" className="hidden min-h-11 items-center px-3 hover:text-amber-light sm:inline-flex">
          {t("Code")}
        </Link>
        <LanguageSwitch />
        {signedIn ? (
          <Link href="/dashboard" className="btn btn-slate btn-sm">
            {t("My boards")}
          </Link>
        ) : (
          <Link href="/login" className="btn btn-slate btn-sm">
            {t("Sign in")}
          </Link>
        )}
      </nav>
    </header>
  );
}
