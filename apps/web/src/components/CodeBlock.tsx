import { CopyButton } from "@/components/CopyButton";

/** Code on slate. `replace` highlights what the reader has to change. */
export function CodeBlock({ code, file, replace = [] }: { code: string; file?: string; replace?: string[] }) {
  const words = [...replace].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = words.length ? code.split(new RegExp(`(${words.join("|")})`)) : [code];
  return (
    <div className="slate-card min-w-0 overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-white/12 py-1.5 pl-5 pr-2">
        <span className="min-w-0 truncate text-sm font-semibold text-bone-soft">{file ?? "Code"}</span>
        <CopyButton text={code} what="code" tone="slate" />
      </div>
      <pre tabIndex={0} className="code px-5 py-4">
        <code>{parts.map((part, i) => (replace.includes(part) ? <b key={i}>{part}</b> : part))}</code>
      </pre>
    </div>
  );
}
