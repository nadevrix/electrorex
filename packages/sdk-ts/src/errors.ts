/** Error thrown for every non-2xx response of the gateway (body shape `{"error": "…"}`). */
export class ElectrorexApiError extends Error {
  override readonly name = "ElectrorexApiError";

  constructor(
    /** HTTP status code (0 when the request never reached the gateway). */
    readonly status: number,
    message: string,
    /** Parsed response body, when there was one. */
    readonly body?: unknown,
  ) {
    super(message);
  }
}

/** Reads a fetch `Response`, returning parsed JSON or throwing `ElectrorexApiError`. */
export async function parseResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) {
    const message =
      typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string"
        ? (body as { error: string }).error
        : `Electrorex gateway responded ${res.status} ${res.statusText}`.trim();
    throw new ElectrorexApiError(res.status, message, body);
  }
  return body as T;
}

/** Wraps network failures (DNS, refused connection, abort) in `ElectrorexApiError` with status 0. */
export async function safeFetch(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchImpl(url, init);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new ElectrorexApiError(0, `Network error calling ${url}: ${reason}`);
  }
}
