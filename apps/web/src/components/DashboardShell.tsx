"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Cpu, LogOut, Menu, Server, X } from "lucide-react";
import { apiFetch, getToken, setToken } from "@/lib/api";

interface Props {
  children: React.ReactNode;
}

export function DashboardShell({ children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [username, setUsername] = useState<string>("");
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    apiFetch<{ user: { username: string } }>("/v1/auth/me")
      .then((res) => setUsername(res.user.username))
      .catch(() => {
        setToken(null);
        router.replace("/login");
      });
  }, [router]);

  const navItems = [
    {
      href: "/dashboard",
      label: "Mis Servidores",
      icon: Server,
      matches:
        pathname === "/dashboard" ||
        pathname.startsWith("/dashboard/servers") ||
        pathname.startsWith("/dashboard/devices"),
    },
    {
      href: "/dashboard/sdk",
      label: "Librerías y SDKs",
      icon: Cpu,
      matches: pathname === "/dashboard/sdk",
    },
  ];

  function handleLogout() {
    setToken(null);
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-[#f3f4f2] text-[#111814] flex flex-col md:flex-row">
      {/* Mobile Header */}
      <div className="md:hidden bg-white px-4 py-3 flex items-center justify-between">
        <Link href="/">
          <img
            src="/assets/electrorex-logo-light.png"
            alt="Electrorex"
            width={132}
            height={38}
            className="h-7 w-auto"
          />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Menú del panel"
          className="rounded-lg p-2 hover:bg-[#f3f4f2]"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Institutional Clean Sidebar */}
      <aside
        className={`${
          mobileOpen ? "block" : "hidden"
        } md:flex md:w-60 md:flex-col md:justify-between bg-white px-4 py-6 shrink-0`}
      >
        <div className="space-y-8">
          <Link href="/" className="hidden md:block px-2">
            <img
              src="/assets/electrorex-logo-light.png"
              alt="Electrorex"
              width={148}
              height={42}
              className="h-7 w-auto"
            />
          </Link>

          <nav aria-label="Dashboard">
            <ul className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={item.matches ? "page" : undefined}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                        item.matches
                          ? "bg-[#f3f4f2] text-[#111814] font-semibold"
                          : "text-[#4a5d53] hover:bg-[#f3f4f2] hover:text-[#111814]"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${item.matches ? "text-[#2ca866]" : ""}`}
                        aria-hidden="true"
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        <div className="pt-6 border-t border-[#111814]/8 space-y-2 px-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-medium text-[#111814]">
              {username ? `@${username}` : "..."}
            </span>
            <span className="text-[#19724f] font-medium">Devnet</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-medium text-[#4a5d53] hover:bg-[#f3f4f2] hover:text-[#111814] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 px-5 py-7 md:px-10 md:py-9">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
