"use client";

import { useT } from "@/lib/i18n";
import { selectNetwork, useNetwork } from "@/lib/network";

/**
 * Which Arbitrum network the person is on. A network that this gateway has not opened yet stays in
 * sight, marked "Soon", and cannot be chosen.
 */
export function NetworkSwitch({ className = "" }: { className?: string }) {
  const { networks, current } = useNetwork();
  const t = useT();
  return (
    <div role="group" aria-label={t("Network")} className={`network ${className}`}>
      {networks.map((n) => (
        <button
          key={n.key}
          type="button"
          className="network-option"
          aria-pressed={n.key === current.key}
          disabled={!n.enabled}
          title={n.enabled ? n.name : t("{name} is coming soon", { name: n.name })}
          onClick={() => selectNetwork(n.key)}
        >
          {n.key === current.key && <span className="network-dot" aria-hidden="true" />}
          {n.label}
          {!n.enabled && (
            <span className="network-soon">
              {t("Soon")}
              <span className="sr-only">{t(": {name} is not open yet", { name: n.name })}</span>
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
