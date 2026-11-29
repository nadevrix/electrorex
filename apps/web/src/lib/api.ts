"use client";

import { useEffect, useState } from "react";

export const GATEWAY_URL = (process.env.NEXT_PUBLIC_GATEWAY_URL ?? "").replace(
  /\/$/,
  ""
);

export function useGatewayDisplayUrl(): string {
  const [url, setUrl] = useState(GATEWAY_URL || "http://localhost:4000");

  useEffect(() => {
    if (GATEWAY_URL) {
      setUrl(GATEWAY_URL);
      return;
    }
    if (typeof window !== "undefined") {
      const host = window.location.hostname;
      if (host === "localhost" || host === "127.0.0.1") {
        setUrl("http://localhost:4000");
      } else {
        setUrl(window.location.origin);
      }
    }
  }, []);

  return url;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("electrorex_token");
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    localStorage.setItem("electrorex_token", token);
  } else {
    localStorage.removeItem("electrorex_token");
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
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
  if (!res.ok) {
    throw new Error((data as { error?: string })?.error ?? `Error ${res.status}`);
  }
  return data as T;
}
