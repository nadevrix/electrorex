"use client";

import { useEffect, useState } from "react";
import { translate } from "@/lib/i18n";

/** Where the gateway is. Empty: at the same address as this page, which is how it is published (apps/cloudflare). */
export const GATEWAY_URL = (process.env.NEXT_PUBLIC_GATEWAY_URL ?? (process.env.NODE_ENV === "development" ? "http://localhost:4000" : "")).replace(/\/$/, "");

const LOCAL_GATEWAY = "http://localhost:4000";
const TOKEN_KEY = "electrorex_token";
const AUTH_PAGES = ["/login", "/register"];

function resolveDisplayUrl(): string {
  if (GATEWAY_URL) return GATEWAY_URL;
  if (typeof window === "undefined") return LOCAL_GATEWAY;
  return window.location.origin;
}

/**
 * Gateway URL as devices should see it (printed in code snippets).
 * Resolved after mount so server and client renders match.
 */
export function useGatewayDisplayUrl(): string {
  const [url, setUrl] = useState(GATEWAY_URL || LOCAL_GATEWAY);
  useEffect(() => setUrl(resolveDisplayUrl()), []);
  return url;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${GATEWAY_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && token) {
    // The session expired or was revoked: drop it and send the user to sign in.
    setToken(null);
    if (typeof window !== "undefined" && !AUTH_PAGES.includes(window.location.pathname)) {
      window.location.assign("/login");
    }
  }

  if (!res.ok) {
    const message = (data as { error?: string })?.error ?? translate("Request failed (HTTP {status})", { status: res.status });
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
