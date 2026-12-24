import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { DashboardShell } from "@/components/DashboardShell";
import { Thing } from "@/components/Thing";
import { PageHead } from "@/components/ui";
import type { ThingName } from "@/lib/art";
import { T } from "@/lib/i18n";

export const metadata: Metadata = { title: "Help" };

/** Questions and answers in English. A plain answer is translated where it is shown; one with a link brings its own <T>. */
const TOPICS: Array<[ThingName, string, ReactNode]> = [
  [
    "esp32",
    "Where do I start?",
    <T values={{ a: <Link href="/dashboard/boards/new" className="link" /> }}>
      {"<a>Add a board</a>, follow its Connect steps, and load its wallet with a little test ETH. After that, one line of code is enough to pay for something."}
    </T>,
  ],
  ["key", "Who keeps the wallet's key?", "We do, encrypted. The board only has a secret that proves who it is. If you lose the board, replace the secret and the money stays where it is."],
  [
    "wallet",
    "Does a wallet need a contract?",
    "No. A wallet is a key and an address, and it can receive and send from the very first second. Contracts belong to other people: a shop, a token, a game. Your board just uses them, like any customer.",
  ],
  ["coin", "Who pays the network fees?", "We do. What the board buys or sends comes out of its own balance, so load it first."],
  ["cash", "How do I take the money out?", "Open the board and use Send in its Wallet tab. You can move everything whenever you want, and the board's limits do not apply to you."],
  [
    "power",
    "What if someone steals the board?",
    "Open its Settings and pause it: the wallet stops signing at once. Then replace the secret. Until you do, its daily limit caps the ETH it can spend.",
  ],
  ["meter", "Does the daily limit cover tokens?", "Not yet: it counts ETH only. If the board holds valuable tokens, limit it to approved contracts in its Settings."],
  [
    "usb",
    "The board will not connect",
    "Open the Serial Monitor at 115200 baud: the sketch from Connect prints what went wrong there. The usual causes are the Wi-Fi password, a secret that was replaced, or a 5 GHz network, which most boards cannot use.",
  ],
  [
    "arduino",
    "My board has no internet",
    "An Arduino Uno, Nano or Mega can have a wallet too. Wire it to a small Wi-Fi module, or plug it into a computer over USB: its Connect tab has both options, with the code and the wiring.",
  ],
  [
    "server",
    "My device is not on the list",
    "If it can send a web request, it can have a wallet: a server, a PLC, a phone, another microcontroller. Choose “Any other device or server” when you add it, and Connect gives you the messages to send.",
  ],
  ["contract", "It says “The action would fail”", "We test every action before sending it, and the shop or token rejected this one. The rest of the message says why: sold out, wrong price, not the owner."],
  ["tray", "What is a project?", "A group of boards that belong together. We create the first one for you, and one is enough for most people."],
  [
    "esp8266",
    "I have hundreds of boards",
    "Open the project and choose Create with code: your own program creates each board and its wallet with one call.",
  ],
  ["blocks", "Is the money real?", "Not on Testnet, the network selected at the top. Test ETH is free and worth nothing, so mistakes cost you nothing. Mainnet, with real money, is marked “Soon” until it opens."],
];

export default function HelpPage() {
  return (
    <DashboardShell>
      <PageHead title={<T>Help</T>} />
      <dl className="slab-card divide-y divide-stone-line px-5 sm:px-8">
        {TOPICS.map(([thing, question, answer]) => (
          <div key={question} className="grid grid-cols-[4rem_1fr] items-center gap-x-5 gap-y-1.5 py-5 sm:grid-cols-[6rem_1fr] md:grid-cols-[6rem_1fr_2fr] md:gap-x-8">
            <Thing name={thing} width={96} className="h-16 w-full sm:h-20" />
            <dt className="text-lg font-extrabold leading-snug"><T>{question}</T></dt>
            <dd className="col-span-2 max-w-2xl leading-relaxed text-ink-soft md:col-span-1">{typeof answer === "string" ? <T>{answer}</T> : answer}</dd>
          </div>
        ))}
      </dl>
      <nav aria-label="Legal" className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
        <Link href="/terms" className="link">
          <T>Terms of use</T>
        </Link>
        <Link href="/privacy" className="link">
          <T>Privacy policy</T>
        </Link>
      </nav>
    </DashboardShell>
  );
}
