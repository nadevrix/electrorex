/** The language model behind the assistant. Any service that speaks the chat completions format works. */

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ChatRequest {
  messages: ChatMessage[];
  tools: object[];
  max_tokens: number;
  reasoning_effort: "low" | "medium" | "high";
}
export interface ChatAnswer {
  content: string;
  toolCalls: ToolCall[];
}
export type Ai = (request: ChatRequest) => Promise<ChatAnswer>;

/** The model cannot answer now. Nothing else of the gateway depends on it. */
export class AiUnavailableError extends Error {
  constructor(readonly usedUp: boolean, detail: string) {
    super(detail);
  }
}

export function readAnswer(raw: unknown): ChatAnswer {
  const message = (raw as { choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown } }> })?.choices?.[0]?.message;
  if (!message) throw new AiUnavailableError(false, "The model sent an answer without a message");
  const calls = Array.isArray(message.tool_calls) ? (message.tool_calls as ToolCall[]) : [];
  return {
    content: typeof message.content === "string" ? message.content.trim() : "",
    toolCalls: calls.filter((c) => typeof c?.function?.name === "string" && typeof c.function.arguments === "string"),
  };
}

/** The first model that can answer does. */
export const firstOf = (...models: Ai[]): Ai => async (request) => {
  for (const [i, model] of models.entries()) {
    try {
      return await model(request);
    } catch (err) {
      if (!(err instanceof AiUnavailableError) || i === models.length - 1) throw err;
      console.warn(`[assistant] a model did not answer, asking the next one: ${err.message}`);
    }
  }
  throw new AiUnavailableError(false, "There is no model");
};

/** A model behind an address, with its key: AI_URL, AI_MODEL and AI_KEY. */
export function httpAi({ url, key, model }: { url: string; key: string; model: string }): Ai {
  return async (request) => {
    let res: Response;
    try {
      res = await fetch(`${url.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
        body: JSON.stringify({ model, ...request }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (err) {
      throw new AiUnavailableError(false, String(err));
    }
    if (!res.ok) throw new AiUnavailableError(res.status === 429 || res.status === 402, `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return readAnswer(await res.json());
  };
}
