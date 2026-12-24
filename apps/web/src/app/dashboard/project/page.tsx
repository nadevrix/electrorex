"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { BoardCard } from "@/components/BoardCard";
import { CodeBlock } from "@/components/CodeBlock";
import { ConfirmAction } from "@/components/ConfirmAction";
import { DashboardShell } from "@/components/DashboardShell";
import { CopyLine, Empty, Field, Loading, Notice, PageHead, Panel, Tabs } from "@/components/ui";
import { apiFetch, useGatewayDisplayUrl } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useAction, useLoad, useTab } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { BoardInProject, LinkedContract } from "@/lib/types";

const TABS = [
  { id: "boards", label: "Boards" },
  { id: "keys", label: "Create with code" },
  { id: "webhooks", label: "Notifications" },
  { id: "bridge", label: "USB bridge" },
  { id: "contracts", label: "Approved contracts" },
] as const;
const TAB_IDS = TABS.map((t) => t.id);

interface Project {
  server: { slug: string; name: string };
  routePrefix: string;
  serverKey?: string;
  devices: BoardInProject[];
  contracts: LinkedContract[];
}
interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}
interface Webhook {
  id: string;
  url: string;
  created_at: string;
}
interface Delivery {
  id: string;
  route: string | null;
  event_type: string;
  attempt: number;
  status_code: number | null;
  ok: boolean;
  error: string | null;
  created_at: string;
}

function Boards({ boards }: { boards: BoardInProject[] }) {
  const t = useT();
  const add = (
    <Link href="/dashboard/boards/new" className="btn btn-amber">
      <Plus className="h-5 w-5" aria-hidden="true" /> {t("Add a board")}
    </Link>
  );
  if (boards.length === 0) {
    return (
      <Panel>
        <Empty art="esp32" action={add}>
          {t("No boards here yet. Add one by hand, or let your own program create them with code.")}
        </Empty>
      </Panel>
    );
  }
  return (
    <>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {boards.map((b) => (
          <BoardCard key={b.id} board={b} />
        ))}
      </ul>
      <p className="mt-6">{add}</p>
    </>
  );
}

function Contracts({ project, reload }: { project: Project; reload: () => Promise<void> }) {
  const t = useT();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [functions, setFunctions] = useState("");
  const [abi, setAbi] = useState("");
  const { busy, error, run } = useAction();
  const path = `/v1/servers/${project.server.slug}/contracts`;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    void run(async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(abi);
      } catch {
        throw new Error(t("The ABI is not valid JSON. Copy all of it, from [ to ]."));
      }
      await apiFetch(path, {
        method: "POST",
        body: JSON.stringify({ name, contractAddress: address.trim(), abi: parsed, allowedFunctions: functions.split(",").map((f) => f.trim()).filter(Boolean) }),
      });
      form.reset();
      setName("");
      setAddress("");
      setFunctions("");
      setAbi("");
      await reload();
    });
  }

  return (
    <div className="space-y-6">
      <Notice>
        {t("Optional. A wallet does not need a contract, and your boards can already use any contract. Approve some here only if you want a board to use those and nothing else.")}
      </Notice>
      {project.contracts.length > 0 && (
        <Panel title={t("Approved contracts")}>
          <ul className="divide-y divide-stone-line">
            {project.contracts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <h3 className="font-bold">{c.name}</h3>
                  <code className="text-[0.85rem]">{c.contract_address}</code>
                  <p className="mt-0.5 text-[0.95rem] text-ink-soft">
                    {c.allowed_functions.length ? t("Only {list}", { list: c.allowed_functions.join(", ") }) : t("All of its functions")}
                  </p>
                </div>
                <ConfirmAction
                  trigger={t("Remove")}
                  message={t("Boards limited to approved contracts will no longer be able to use {name}.", { name: c.name })}
                  confirmLabel={t("Remove approval")}
                  onConfirm={async () => {
                    await apiFetch(`${path}/${c.id}`, { method: "DELETE" });
                    await reload();
                  }}
                />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel art="padlock" title={t("Approve a contract")} intro={t("A shop, a token, a game: any contract on Arbitrum that you trust.")}>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="c-name" label={t("Name")}>
              <input id="c-name" className="field" required maxLength={64} autoComplete="off" placeholder={t("Spare parts shop")} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field id="c-address" label={t("Address")}>
              <input id="c-address" className="field font-mono text-sm" required pattern="0x[0-9a-fA-F]{40}" spellCheck={false} autoComplete="off" placeholder="0x…" value={address} onChange={(e) => setAddress(e.target.value)} />
            </Field>
          </div>
          <Field id="c-functions" label={t("Functions it can use (optional)")} hint={t("Separate them with commas. Leave it empty to allow them all.")}>
            <input id="c-functions" className="field font-mono text-sm" spellCheck={false} autoComplete="off" placeholder="buy, approve" aria-describedby="c-functions-hint" value={functions} onChange={(e) => setFunctions(e.target.value)} />
          </Field>
          <Field id="c-abi" label="ABI" hint={t("The contract's list of functions, in JSON. You can find it in the Contract tab of its Arbiscan page.")}>
            <textarea id="c-abi" className="field" rows={5} required spellCheck={false} placeholder="[ … ]" aria-describedby="c-abi-hint" value={abi} onChange={(e) => setAbi(e.target.value)} />
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          <button type="submit" disabled={busy} className="btn btn-amber">
            {busy ? t("Approving…") : t("Approve it")}
          </button>
        </form>
      </Panel>
    </div>
  );
}

function ApiKeys({ slug }: { slug: string }) {
  const path = `/v1/servers/${slug}/api-keys`;
  const t = useT();
  const { data, error: loadError, reload } = useLoad(() => apiFetch<{ apiKeys: ApiKey[] }>(path));
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const gatewayUrl = useGatewayDisplayUrl();
  const active = data?.apiKeys.filter((k) => !k.revoked_at) ?? [];
  const key = created ?? "YOUR_KEY";

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    void run(async () => {
      const res = await apiFetch<{ apiKey: string }>(path, { method: "POST", body: JSON.stringify({ name }) });
      setCreated(res.apiKey);
      form.reset();
      setName("");
      await reload();
    });
  }

  return (
    <div className="space-y-6">
      <Panel
        art="tray"
        title={t("One call creates a board and its wallet")}
        intro={t("For when you have many: your own program creates them, and each one comes back with its wallet ready.")}
      >
        <CodeBlock
          file={t("1. Your program asks")}
          code={`curl -X POST "${gatewayUrl}/v1/servers/${slug}/devices" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "Kiosk 001", "chipType": "ESP32"}'\n`}
          replace={created ? undefined : [key]}
        />
        <div className="mt-4">
          <CodeBlock
            file={t("2. It gets back")}
            code={`{\n  "device": {\n    "route": "you/${slug}/kiosk-001",\n    "device_wallet": "0x…",\n    …\n  },\n  "deviceSecret": "sec_live_…"\n}\n`}
          />
        </div>
        <p className="mt-4 max-w-2xl leading-relaxed text-ink-soft">
          {t("3. Write that route and secret into the board, and it can use its wallet. Save the secret when it arrives: a key cannot ask for it again. Only you can see it here.")}
        </p>
      </Panel>
      <Panel
        art="key"
        title={t("Create a key")}
        intro={t("Your program uses it to prove it is yours. A key can create boards, send them orders and read what they do. It cannot move money, raise limits or see the secrets of boards you already have.")}
      >
        <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1 basis-64">
            <Field id="key-name" label={t("What is it for?")}>
              <input id="key-name" className="field" required maxLength={64} autoComplete="off" placeholder={t("My website")} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <button type="submit" disabled={busy} className="btn btn-amber">
            {busy ? t("Creating…") : t("Create key")}
          </button>
        </form>
        {error && (
          <div className="mt-4">
            <Notice tone="bad">{error}</Notice>
          </div>
        )}
        {created && (
          <div className="mt-5 space-y-3">
            <Notice tone="good">{t("Copy it now: it will not be shown again.")}</Notice>
            <CopyLine value={created} what={t("API key")} />
          </div>
        )}
      </Panel>
      {loadError && <Notice tone="bad">{loadError}</Notice>}
      {active.length > 0 && (
        <Panel title={t("Your keys")}>
          <ul className="divide-y divide-stone-line">
            {active.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <h3 className="font-bold">{k.name}</h3>
                  <p className="text-[0.95rem] text-ink-soft">
                    <code className="text-[0.85rem]">{k.key_prefix}</code>, {k.last_used_at ? t("last used {date}", { date: formatDateTime(k.last_used_at) }) : t("not used yet")}
                  </p>
                </div>
                <ConfirmAction
                  trigger={t("Revoke")}
                  message={t("Anything that uses {name} stops working at once.", { name: k.name })}
                  confirmLabel={t("Revoke it")}
                  onConfirm={async () => {
                    await apiFetch(`${path}/${k.id}`, { method: "DELETE" });
                    await reload();
                  }}
                />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title={t("See what they do")} intro={t("The same key reads their activity.")}>
        <CodeBlock file="Terminal" code={`curl -H "Authorization: Bearer ${key}" \\\n  "${gatewayUrl}/v1/servers/${slug}/events?limit=20"\n`} replace={created ? undefined : [key]} />
      </Panel>
    </div>
  );
}

function Webhooks({ slug }: { slug: string }) {
  const path = `/v1/servers/${slug}/webhooks`;
  const t = useT();
  const { data, error: loadError, reload } = useLoad(() => apiFetch<{ webhooks: Webhook[]; logs: Delivery[] }>(path), 15_000);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    void run(async () => {
      const res = await apiFetch<{ webhook: { secret: string } }>(path, { method: "POST", body: JSON.stringify({ url: url.trim() }) });
      setSecret(res.webhook.secret);
      form.reset();
      setUrl("");
      await reload();
    });
  }

  return (
    <div className="space-y-6">
      <Panel art="bell" title={t("Get notified")} intro={t("We call your server when an action is confirmed or fails, and when a board answers an order.")}>
        <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1 basis-72">
            <Field id="hook-url" label={t("Your server's address")}>
              <input id="hook-url" className="field font-mono text-sm" type="url" required placeholder="https://example.com/electrorex" value={url} onChange={(e) => setUrl(e.target.value)} />
            </Field>
          </div>
          <button type="submit" disabled={busy} className="btn btn-amber">
            {busy ? t("Adding…") : t("Add")}
          </button>
        </form>
        {error && (
          <div className="mt-4">
            <Notice tone="bad">{error}</Notice>
          </div>
        )}
        {secret && (
          <div className="mt-5 space-y-3">
            <Notice tone="good">
              {t("Copy this secret now: it will not be shown again. Use it to check the X-Electrorex-Signature header, so you know the call came from us.")}
            </Notice>
            <CopyLine value={secret} what={t("webhook secret")} />
          </div>
        )}
      </Panel>
      {loadError && <Notice tone="bad">{loadError}</Notice>}
      {data && data.webhooks.length > 0 && (
        <Panel title={t("Where we call")}>
          <ul className="divide-y divide-stone-line">
            {data.webhooks.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
                <code className="min-w-0 text-[0.9rem]">{w.url}</code>
                <ConfirmAction
                  trigger={t("Remove")}
                  message={t("We will stop calling this address.")}
                  confirmLabel={t("Remove it")}
                  onConfirm={async () => {
                    await apiFetch(`${path}/${w.id}`, { method: "DELETE" });
                    await reload();
                  }}
                />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {data && data.logs.length > 0 && (
        <Panel title={t("Recent calls")}>
          <ul className="divide-y divide-stone-line">
            {data.logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                <span className="min-w-0 break-words">
                  <code className="text-[0.88rem]">{l.event_type}</code>{" "}
                  <span className="text-[0.92rem] text-ink-soft">
                    {l.route} {formatDateTime(l.created_at)}
                    {l.attempt > 1 ? t(", attempt {n}", { n: l.attempt }) : ""}
                  </span>
                </span>
                <span className={`font-bold ${l.ok ? "text-rex-deep" : "text-rust"}`}>{l.ok ? t("Received ({code})", { code: String(l.status_code) }) : t("Failed ({code})", { code: l.status_code ?? t("no answer") })}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Bridge({ project, reload }: { project: Project; reload: () => Promise<void> }) {
  const [visible, setVisible] = useState(false);
  const t = useT();
  return (
    <Panel
      art="usb"
      title={t("Key for the USB bridge")}
      intro={t("Boards without internet, such as an Arduino Uno, talk through a computer. That computer uses this key, which works for every board in the project. Each board's Connect tab has the command ready to copy.")}
    >
      <div className="flex flex-wrap items-start gap-4">
        {visible && project.serverKey ? (
          <CopyLine value={project.serverKey} what={t("project key")} />
        ) : (
          <button type="button" className="btn btn-stone btn-sm" onClick={() => setVisible(true)}>
            {t("Show the key")}
          </button>
        )}
        <ConfirmAction
          trigger={t("Replace the key")}
          message={t("This project's bridges disconnect until you restart them with the new key.")}
          confirmLabel={t("Replace it")}
          onConfirm={async () => {
            await apiFetch(`/v1/servers/${project.server.slug}/rotate-key`, { method: "POST" });
            setVisible(true);
            await reload();
          }}
        />
      </div>
    </Panel>
  );
}

function ProjectView({ slug }: { slug: string }) {
  const { data, error, reload } = useLoad(() => apiFetch<Project>(`/v1/servers/${slug}`));
  const [tab, setTab] = useTab(TAB_IDS, "boards");
  const t = useT();
  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <Loading what={t("the project")} />;
  return (
    <>
      <p className="mb-3">
        <Link href="/dashboard" className="link">
          {t("Boards")}
        </Link>
      </p>
      <PageHead title={data.server.name} art="tray">
        {t("A project is a group of boards that belong together.")}
      </PageHead>
      <Tabs label={t("{name} sections", { name: data.server.name })} tabs={TABS} current={tab} onChange={setTab} />
      {tab === "boards" && <Boards boards={data.devices} />}
      {tab === "contracts" && <Contracts project={data} reload={reload} />}
      {tab === "keys" && <ApiKeys slug={slug} />}
      {tab === "webhooks" && <Webhooks slug={slug} />}
      {tab === "bridge" && <Bridge project={data} reload={reload} />}
    </>
  );
}

function OpenProject() {
  const slug = useSearchParams().get("slug") ?? "";
  const t = useT();
  return slug ? <ProjectView key={slug} slug={encodeURIComponent(slug)} /> : <Notice tone="bad">{t("This link does not say which project to open.")}</Notice>;
}

export default function ProjectPage() {
  const t = useT();
  return (
    <DashboardShell>
      <Suspense fallback={<Loading what={t("the project")} />}>
        <OpenProject />
      </Suspense>
    </DashboardShell>
  );
}
