/** Claude as the model of the assistant, through its official library. */
import Anthropic from "@anthropic-ai/sdk";
import { AiUnavailableError, type Ai, type ChatMessage } from "./model.js";

interface ToolShape { function: { name: string; description: string; parameters: object } }

/** What repeats from one question to the next is read again at a tenth of its price. */
const cache_control = { type: "ephemeral" } as const;

function toClaude(messages: ChatMessage[]): Pick<Anthropic.MessageCreateParams, "system" | "messages"> {
  const system: Anthropic.TextBlockParam[] = [];
  const talk: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === "system") {
      system.push({ type: "text", text: m.content, ...(!system.length && { cache_control }) });
    } else if (m.role === "tool") {
      const result: Anthropic.ToolResultBlockParam = { type: "tool_result", tool_use_id: m.tool_call_id, content: m.content };
      const last = talk.at(-1);
      // The results of one turn go together, in one message.
      if (last?.role === "user" && Array.isArray(last.content)) last.content.push(result);
      else talk.push({ role: "user", content: [result] });
    } else if (m.role === "assistant" && m.raw) {
      talk.push({ role: "assistant", content: m.raw as Anthropic.ContentBlockParam[] });
    } else if (m.role === "assistant" && m.tool_calls) {
      const calls = m.tool_calls.map((c): Anthropic.ToolUseBlockParam => ({ type: "tool_use", id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments) }));
      talk.push({ role: "assistant", content: [...(m.content ? [{ type: "text" as const, text: m.content }] : []), ...calls] });
    } else {
      talk.push({ role: m.role, content: m.content || "…" });
    }
  }
  return { system, messages: talk };
}

export function claudeAi({ key, model }: { key: string; model: string }): Ai {
  // No retries here: inLine waits, and lets the others know.
  const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: 45_000 });
  return async (request) => {
    const tools = (request.tools as ToolShape[]).map(({ function: f }, i, all): Anthropic.Tool => ({
      name: f.name,
      description: f.description,
      input_schema: f.parameters as Anthropic.Tool.InputSchema,
      ...(i === all.length - 1 && { cache_control }),
    }));
    let answer: Anthropic.Message;
    try {
      answer = await client.messages.create({ model, max_tokens: request.max_tokens, output_config: { effort: request.reasoning_effort }, tools, ...toClaude(request.messages) });
    } catch (err) {
      if (!(err instanceof Anthropic.APIError)) throw err;
      // The key, its credit, or the monthly limit that its owner set. Asking again in a moment changes nothing.
      const usedUp = [401, 402, 403].includes(err.status ?? 0) || err.type === "billing_error" || /credit balance|reached your specified/i.test(err.message);
      const busy = err.status === 429 || err.status === 529;
      const seconds = Number(err.headers?.get("retry-after") ?? 10);
      throw new AiUnavailableError(usedUp, `Claude: ${err.message.slice(0, 200)}`, busy && !usedUp && seconds >= 0 ? seconds * 1000 + 250 : undefined);
    }
    // Cut short or declined: half a call must not be run.
    const complete = answer.stop_reason === "tool_use";
    return {
      content: answer.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim(),
      toolCalls: complete ? answer.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, type: "function" as const, function: { name: b.name, arguments: JSON.stringify(b.input) } }] : [])) : [],
      raw: answer.content,
    };
  };
}
