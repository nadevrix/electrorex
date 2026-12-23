"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getToken } from "@/lib/api";

/** Header of the public pages. It sits on the scenery, without a bar of its own. */
export function SiteHeader() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(Boolean(getToken())), []);

  return (
    <header className="relative z-20 mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-8 sm:py-6">
      <Link href="/" aria-label="Electrorex, home" className="flex-none">
        <img src="/assets/logo.svg" alt="" width={991} height={242} className="logo h-11 w-auto sm:h-[3.75rem]" />
      </Link>
      <nav aria-label="Main" className="flex items-center gap-1 text-[0.95rem] font-semibold text-bone sm:gap-2">
        <Link href="/#how" className="hidden min-h-11 items-center px-3 hover:text-amber-light md:inline-flex">
          How it works
        </Link>
        <Link href="/sdk" className="hidden min-h-11 items-center px-3 hover:text-amber-light sm:inline-flex">
          Code
        </Link>
        {signedIn ? (
          <Link href="/dashboard" className="btn btn-slate btn-sm">
            My boards
          </Link>
        ) : (
          <Link href="/login" className="btn btn-slate btn-sm">
            Sign in
          </Link>
        )}
      </nav>
    </header>
  );
}
