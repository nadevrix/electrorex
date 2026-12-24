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
  /**
   * `usedUp`: it will not answer in a while, because its quota or its credit is gone, or it rejects us.
   * `retryInMs`: it is only busy, and says when it takes questions again.
   */
  constructor(readonly usedUp: boolean, detail: string, readonly retryInMs?: number) {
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
  let allUsedUp = true;
  let soonest: number | undefined;
  for (const [i, model] of models.entries()) {
    try {
      return await model(request);
    } catch (err) {
      if (!(err instanceof AiUnavailableError)) throw err;
      allUsedUp &&= err.usedUp;
      if (err.retryInMs !== undefined) soonest = Math.min(soonest ?? Infinity, err.retryInMs);
      if (i === models.length - 1) throw new AiUnavailableError(allUsedUp, err.message, soonest);
      console.warn(`[assistant] a model did not answer, asking the next one: ${err.message}`);
    }
  }
  throw new AiUnavailableError(false, "There is no model");
};

const MOST_IN_LINE = 40;

/** When the model is busy, the questions wait in line instead of failing, and are answered in order. */
export function inLine(model: Ai, longestMs = 130_000): Ai {
  let line: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  const patiently = async (request: ChatRequest, until: number): Promise<ChatAnswer> => {
    for (;;) {
      if (Date.now() > until) throw new AiUnavailableError(false, "The line was too long");
      try {
        return await model(request);
      } catch (err) {
        if (!(err instanceof AiUnavailableError) || err.retryInMs === undefined || Date.now() + err.retryInMs > until) throw err;
        await new Promise((resolve) => setTimeout(resolve, err.retryInMs));
      }
    }
  };

  return async (request) => {
    const until = Date.now() + longestMs;
    if (waiting === 0) {
      try {
        return await model(request);
      } catch (err) {
        if (!(err instanceof AiUnavailableError) || err.retryInMs === undefined) throw err;
      }
    }
    if (waiting >= MOST_IN_LINE) throw new AiUnavailableError(false, "The line was too long");
    waiting++;
    const mine = line.then(() => patiently(request, until));
    line = mine.catch(() => undefined);
    try {
      return await mine;
    } finally {
      waiting--;
    }
  };
}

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
    if (!res.ok) {
      const text = (await res.text()).slice(0, 200);
      // 401 and 403: it does not take our key, or us. Asking again in a moment changes nothing.
      const usedUp = [401, 402, 403].includes(res.status) || (res.status === 429 && /quota|credit|balance/i.test(text));
      // Too many questions in one minute is also a 429, and that one passes soon.
      const seconds = Number(res.headers.get("retry-after") ?? 15);
      throw new AiUnavailableError(usedUp, `HTTP ${res.status}: ${text}`, res.status === 429 && !usedUp && seconds >= 0 ? seconds * 1000 + 250 : undefined);
    }
    return readAnswer(await res.json());
  };
}
