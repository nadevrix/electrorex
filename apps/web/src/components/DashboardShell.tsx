"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, CircleHelp, Code, Cpu, LogOut } from "lucide-react";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { NetworkSwitch } from "@/components/NetworkSwitch";
import { apiFetch, getToken, setToken } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useNetwork } from "@/lib/network";

const NAV = [
  { href: "/dashboard", label: "Boards", Icon: Cpu, matches: (p: string) => p === "/dashboard" || p.startsWith("/dashboard/board") || p === "/dashboard/project" },
  { href: "/dashboard/activity", label: "Activity", Icon: Activity, matches: (p: string) => p === "/dashboard/activity" },
  { href: "/dashboard/code", label: "Code", Icon: Code, matches: (p: string) => p === "/dashboard/code" },
  { href: "/dashboard/help", label: "Help", Icon: CircleHelp, matches: (p: string) => p === "/dashboard/help" },
];

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const { current: network, loaded } = useNetwork();
  const t = useT();

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    apiFetch<{ user: { username: string } }>("/v1/auth/me")
      .then(({ user }) => setUsername(user.username))
      .catch(() => undefined); // an expired session is handled in apiFetch; each page shows its own errors
  }, [router]);

  function signOut() {
    setToken(null);
    router.push("/login");
  }

  return (
    <div className="slab-quiet on-stone min-h-dvh pb-24 md:pb-12">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-bone focus:px-4 focus:py-2">
        {t("Skip to content")}
      </a>
      <header className="shell-bar slate relative z-30">
        <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto] items-center gap-4 px-4 sm:px-6 md:grid-cols-[1fr_auto_1fr]">
          <Link href="/dashboard" aria-label={t("Electrorex, your boards")} className="justify-self-start">
            <img src="/assets/logo.svg" alt="" width={991} height={242} className="logo h-10 w-auto sm:h-11" />
          </Link>
          <nav aria-label={t("Main")} className="hidden items-center gap-1 md:flex">
            {NAV.map(({ href, label, matches }) => (
              <Link key={href} href={href} className="tab" aria-current={matches(pathname) ? "page" : undefined}>
                {t(label)}
              </Link>
            ))}
          </nav>
          <div className="flex min-w-0 items-center gap-3 justify-self-end">
            <span className="max-w-32 truncate text-[0.95rem] font-semibold text-bone-soft">{username}</span>
            <button type="button" onClick={signOut} className="btn btn-slate btn-sm">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="max-sm:sr-only">{t("Sign out")}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Its place is kept while it loads, so the page does not jump. */}
      <div className="relative z-20 mx-auto mt-5 flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-6">
        <NetworkSwitch />
        <p className="min-h-12 min-w-0 flex-[1_1_16rem] content-center text-[0.95rem] text-ink-soft sm:min-h-6">
          {!loaded
            ? null
            : !network.live
            ? t("This server is not connected to {network} yet: you can set up your boards, but nothing will be sent.", { network: network.name })
            : network.testnet
            ? t("Test network ({network}): everything works, but the money is not real.", { network: network.name })
            : t("{network}: the money is real.", { network: network.name })}
        </p>
        <LanguageSwitch className="ml-auto" />
      </div>

      <main id="content" className="relative z-10 mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8">
        {children}
      </main>

      <nav aria-label={t("Main")} className="slate fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-white/15 pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map(({ href, label, Icon, matches }) => (
          <Link
            key={href}
            href={href}
            aria-current={matches(pathname) ? "page" : undefined}
            className="flex min-h-16 flex-col items-center justify-center gap-1 text-[0.8rem] font-semibold text-bone-soft aria-[current=page]:text-amber-light"
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            {t(label)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
