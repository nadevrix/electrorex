"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { Notice } from "@/components/ui";
import { apiFetch, getToken, setToken } from "@/lib/api";
import { useT, T } from "@/lib/i18n";

interface AuthFormProps {
  mode: "login" | "register";
}

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Until the page has its code, the browser would send the form by itself, with the password in the address.
  const [ready, setReady] = useState(false);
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
    // What was written while the page was loading.
    setUsername(inputs[0]!.value.toLowerCase());
    setPassword(inputs[1]!.value);
    setReady(true);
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
      const msg = err instanceof Error ? err.message : t("That did not work. Try again.");
      setServerError(msg);
      setAnnouncement(msg);
      userRef.current?.focus();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative isolate min-h-dvh overflow-hidden bg-night">
      <img src="/art/forest-deep.webp" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-80" />
      <SiteHeader />
      <main className="mx-auto grid max-w-5xl items-center gap-10 px-4 pb-16 pt-6 sm:pt-10 lg:grid-cols-[1fr_1.1fr]">
        <img src="/art/amber-key.webp" alt="" width={1000} height={833} className="mx-auto hidden w-full max-w-md lg:block" />
        <div className="slab-card on-stone mx-auto w-full max-w-lg p-6 sm:p-9">
          <h1 className="display carved text-[clamp(1.7rem,4vw,2.3rem)]">{isRegister ? t("Create your account") : t("Welcome back")}</h1>
          <p className="mt-2 leading-relaxed text-ink-soft">
            {isRegister ? t("Next, you will give your first board a wallet.") : t("Sign in to see your boards and their wallets.")}
          </p>

          <div aria-live="polite" className="sr-only">
            {announcement}
          </div>

          <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-7 space-y-5">
            <div>
              <label htmlFor="auth-username" className="mb-1.5 block font-semibold">
                {t("Username")}
              </label>
              <input
                ref={userRef}
                id="auth-username"
                name="username"
                type="text"
                required
                minLength={3}
                maxLength={24}
                pattern="[a-z0-9_\-]{3,24}"
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="username"
                aria-invalid="false"
                data-error="username-error"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                className="field"
              />
              {isRegister && <span className="field-hint">{t("3 to 24 letters, numbers, hyphens or underscores.")}</span>}
              <span id="username-error" className="field-error-msg">
                {t("Use 3 to 24 lowercase letters, numbers, hyphens or underscores.")}
              </span>
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1.5 block font-semibold">
                {t("Password")}
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={isRegister ? 8 : 1}
                autoComplete={isRegister ? "new-password" : "current-password"}
                aria-invalid="false"
                data-error="password-error"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="field"
              />
              {isRegister && <span className="field-hint">{t("At least 8 characters. Keep it safe: we cannot reset it by email yet.")}</span>}
              <span id="password-error" className="field-error-msg">
                {isRegister ? t("Use at least 8 characters.") : t("Enter your password.")}
              </span>
            </div>

            {serverError && <Notice tone="bad">{serverError}</Notice>}

            <button type="submit" disabled={loading || !ready} className="btn btn-amber w-full text-base">
              {loading ? t("One moment…") : isRegister ? t("Create account") : t("Sign in")}
            </button>
            {isRegister && (
              <p className="text-[0.92rem] leading-snug text-ink-soft">
                <T values={{ a: <Link href="/terms" className="link" />, b: <Link href="/privacy" className="link" /> }}>
                  {"By creating an account you accept the <a>Terms</a> and the <b>Privacy policy</b>."}
                </T>
              </p>
            )}
          </form>

          <p className="mt-6 text-ink-soft">
            {isRegister ? t("Already have an account?") : t("First time here?")}{" "}
            <Link href={isRegister ? "/login" : "/register"} className="link">
              {isRegister ? t("Sign in") : t("Create an account")}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
