"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { apiFetch, getToken, setToken } from "@/lib/api";

interface AuthFormProps {
  mode: "login" | "register";
}

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const isRegister = mode === "register";

  useEffect(() => {
    if (getToken()) {
      router.replace("/dashboard");
    }
  }, [router]);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const inputs = Array.from(form.querySelectorAll<HTMLInputElement>("input"));
    const announced = new WeakSet<HTMLInputElement>();

    const syncAria = (el: HTMLInputElement, announce = false) => {
      const supportsUserInvalid =
        typeof CSS !== "undefined" && CSS.supports("selector(:user-invalid)");
      const invalid = supportsUserInvalid ? el.matches(":user-invalid") : !el.validity.valid;
      const errId = el.dataset.error;

      if (invalid) {
        el.setAttribute("aria-invalid", "true");
        if (errId) el.setAttribute("aria-describedby", errId);
        if (!supportsUserInvalid) el.classList.add("user-invalid-fallback");
        if (announce && !announced.has(el) && errId) {
          const msgEl = document.getElementById(errId);
          if (msgEl) setAnnouncement(msgEl.textContent ?? "");
          announced.add(el);
        }
      } else {
        el.setAttribute("aria-invalid", "false");
        el.removeAttribute("aria-describedby");
        el.classList.remove("user-invalid-fallback");
        announced.delete(el);
      }
    };

    for (const input of inputs) input.setAttribute("aria-invalid", "false");

    const onBlur = (e: Event) => {
      if (e.target instanceof HTMLInputElement) syncAria(e.target, true);
    };
    const onInput = (e: Event) => {
      if (e.target instanceof HTMLInputElement && e.target.hasAttribute("aria-invalid")) {
        syncAria(e.target, false);
      }
    };
    const onInvalid = (e: Event) => {
      if (e.target instanceof HTMLInputElement) {
        announced.add(e.target);
        syncAria(e.target, false);
      }
    };

    form.addEventListener("blur", onBlur, true);
    form.addEventListener("input", onInput);
    form.addEventListener("invalid", onInvalid, true);
    return () => {
      form.removeEventListener("blur", onBlur, true);
      form.removeEventListener("input", onInput);
      form.removeEventListener("invalid", onInvalid, true);
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    const form = formRef.current;
    if (form && !form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLInputElement>(":invalid");
      if (firstInvalid) {
        firstInvalid.setAttribute("aria-invalid", "true");
        if (firstInvalid.dataset.error) {
          firstInvalid.setAttribute("aria-describedby", firstInvalid.dataset.error);
        }
        firstInvalid.focus();
      }
      return;
    }

    setLoading(true);
    try {
      const endpoint = isRegister ? "/v1/auth/register" : "/v1/auth/login";
      const data = await apiFetch<{ token: string }>(endpoint, {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      setToken(data.token);
      router.push("/dashboard");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error de autenticación";
      setServerError(msg);
      setAnnouncement(msg);
      userRef.current?.focus();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f3f4f2] text-[#111814] flex flex-col">
      <SiteHeader />

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 md:p-9 shadow-[0_10px_35px_rgba(17,24,20,0.05)]">
          <div className="mb-7">
            <img
              src="/assets/electrorex-logo-light.png"
              alt="Electrorex"
              width={140}
              height={40}
              className="h-7 w-auto mb-5"
            />
            <h1 className="text-2xl font-semibold tracking-tight">
              {isRegister ? "Crear cuenta" : "Iniciar sesión"}
            </h1>
            <p className="mt-1 text-sm text-[#4a5d53]">
              {isRegister
                ? "Elige un username único; será el prefijo de tus servidores y chips."
                : "Accede a tus servidores, microcontroladores y API Keys."}
            </p>
          </div>

          <div aria-live="polite" className="visually-hidden">
            {announcement}
          </div>

          <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="auth-username" className="block text-xs font-semibold text-[#111814] mb-1.5">
                Username
              </label>
              <input
                ref={userRef}
                id="auth-username"
                name="username"
                type="text"
                required
                minLength={3}
                autoComplete="username"
                aria-invalid="false"
                data-error="username-error"
                placeholder="ej. miempresa"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-xl bg-[#f3f4f2] px-4 py-3 text-sm text-[#111814] focus:outline-2 focus:outline-[#2ca866]"
              />
              <span id="username-error" className="field-error-msg">
                Mínimo 3 caracteres alfanuméricos.
              </span>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-[#111814] mb-1.5">
                Contraseña
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={4}
                autoComplete={isRegister ? "new-password" : "current-password"}
                aria-invalid="false"
                data-error="password-error"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl bg-[#f3f4f2] px-4 py-3 text-sm text-[#111814] focus:outline-2 focus:outline-[#2ca866]"
              />
              <span id="password-error" className="field-error-msg">
                Mínimo 4 caracteres.
              </span>
            </div>

            {serverError && (
              <div role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {serverError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#111814] py-3.5 text-sm font-semibold text-white hover:bg-[#19724f] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading
                ? "Procesando..."
                : isRegister
                  ? "Crear cuenta →"
                  : "Iniciar sesión →"}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-[#4a5d53]">
            {isRegister ? (
              <>
                ¿Ya tienes cuenta?{" "}
                <Link href="/login" className="font-semibold text-[#19724f] hover:underline">
                  Iniciar sesión
                </Link>
              </>
            ) : (
              <>
                ¿Nuevo en Electrorex?{" "}
                <Link href="/register" className="font-semibold text-[#19724f] hover:underline">
                  Crear cuenta
                </Link>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
