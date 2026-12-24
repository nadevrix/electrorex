import { currentLocale, translate, type Translate } from "@/lib/i18n";
import { isTestnet } from "@/lib/network";
import type { ActivityRecord } from "@/lib/types";

/** `0x1234…abcd`: keeps both ends of a hash or address readable. */
export function shortHex(value: string | null | undefined, head = 6, tail = 4): string {
  if (!value) return "";
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** Decimal text without endless digits: "0.198000000000000001" → "0.198". Never rounds up. */
export function formatAmount(value: string | null | undefined, decimals = 6): string {
  if (!value) return "0";
  const [whole = "0", fraction = ""] = value.split(".");
  const kept = fraction.slice(0, decimals).replace(/0+$/, "");
  if (!kept && whole === "0" && /[1-9]/.test(fraction)) return `<0.${"0".repeat(decimals - 1)}1`;
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${kept ? `.${kept}` : ""}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(currentLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function timeAgo(iso: string | null | undefined, t: Translate = translate): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return t("never");
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{n} min ago", { n: minutes });
  if (minutes < 60 * 24) return t("{n} h ago", { n: Math.round(minutes / 60) });
  return formatDateTime(iso);
}

const CHIP_LABELS: Record<string, string> = {
  ESP32: "ESP32",
  ESP8266: "ESP8266",
  ARDUINO: "Arduino",
  RASPBERRY_PI: "Raspberry Pi",
  LINUX: "Linux",
  OTHER: "Other device",
};
export const chipLabel = (chip: string, t: Translate = translate) => t(CHIP_LABELS[chip] ?? chip);

export interface ActivityText {
  title: string;
  detail: string;
  icon: "payment" | "nft" | "contract" | "cash" | "record";
}

/** What happened, in the words a person would use. */
export function describeActivity(a: ActivityRecord, t: Translate = translate): ActivityText {
  const amount = a.value && a.value !== "0" ? `${formatAmount(a.value)} ${a.unit ?? ""}`.trim() : "";
  switch (a.kind) {
    case "PAYMENT":
      return { title: t("Send {amount}", { amount }), detail: t("to {address}", { address: shortHex(a.subject) }), icon: "payment" };
    case "NFT_TRANSFER": {
      const id = a.args?.[2];
      return {
        title: id === undefined ? t("Send NFT") : t("Send NFT #{id}", { id: String(id).slice(0, 12) }),
        detail: t("to {address}", { address: shortHex(a.subject) }),
        icon: "nft",
      };
    }
    case "CONTRACT_CALL":
      return {
        title: t("Call {name}", { name: a.function_name ?? t("a contract") }),
        detail: amount ? t("on {address}, paying {amount}", { address: shortHex(a.contract_target), amount }) : t("on {address}", { address: shortHex(a.contract_target) }),
        icon: "contract",
      };
    case "CASH_SALE":
      return { title: t("Cash sale of {amount}", { amount }), detail: a.subject ?? "", icon: "cash" };
    default:
      return { title: t("Record {what}", { what: amount || a.subject || t("data") }), detail: amount ? (a.subject ?? "") : "", icon: "record" };
  }
}

/** The network of a board, and whether its money is worth something. */
export const networkName = (chain: string, t: Translate = translate) => t(isTestnet(chain) ? "Arbitrum, with test money" : "Arbitrum, with real money");
