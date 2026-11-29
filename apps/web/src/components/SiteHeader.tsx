"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

export function SiteHeader() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const links = [
    { href: "/#como-funciona", label: "Arquitectura" },
    { href: "/#casos", label: "Casos de uso" },
    { href: "/#donaciones", label: "Donaciones" },
    { href: "/sdk", label: "Librerías y SDKs" },
    { href: "/dashboard", label: "Dashboard" },
  ];

  return (
    <header className="sticky top-4 z-40 mx-auto max-w-6xl px-4">
      <div className="rounded-2xl bg-white px-5 py-3 shadow-[0_6px_24px_rgba(17,24,20,0.06)]">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="flex items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2ca866] rounded-lg"
          >
            <img
              src="/assets/electrorex-logo-light.png"
              alt="Electrorex"
              width={156}
              height={45}
              className="h-8 w-auto"
            />
          </Link>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
            <ul className="flex items-center gap-7 text-sm font-medium text-[#4a5d53]">
              {links.map((item) => {
                const isCurrent = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={isCurrent ? "page" : undefined}
                      className={`transition-colors hover:text-[#111814] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2ca866] rounded px-1 py-0.5 ${
                        isCurrent ? "text-[#111814] font-semibold" : ""
                      }`}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-full border border-[#111814]/15 px-4 py-2 text-xs font-semibold text-[#111814] hover:bg-[#f3f4f2] transition-colors"
            >
              Iniciar sesión
            </Link>
            <Link
              href="/register"
              className="rounded-full bg-[#37ad6b] px-4 py-2 text-xs font-semibold text-[#0b1810] hover:bg-[#2ca866] transition-colors"
            >
              Comenzar
            </Link>
          </div>

          <button
            type="button"
            className="md:hidden rounded-lg p-2 text-[#111814] hover:bg-[#f3f4f2]"
            aria-expanded={mobileOpen}
            aria-controls="mobile-site-menu"
            aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen && (
          <nav
            id="mobile-site-menu"
            aria-label="Mobile"
            className="mt-3 pt-3 border-t border-[#111814]/10 md:hidden"
          >
            <ul className="space-y-2 text-sm font-medium text-[#111814]">
              {links.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={pathname === item.href ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className="block rounded-lg px-3 py-2 hover:bg-[#f3f4f2]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              <li className="pt-2 flex gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center rounded-full border border-[#111814]/15 px-4 py-2 text-xs font-semibold"
                >
                  Iniciar sesión
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center rounded-full bg-[#37ad6b] px-4 py-2 text-xs font-semibold text-[#0b1810]"
                >
                  Comenzar
                </Link>
              </li>
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}
