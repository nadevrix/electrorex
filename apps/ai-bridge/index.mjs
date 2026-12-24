/**
 * The step between the gateway and the service of the model, for when that service does not take calls from Cloudflare.
 * It runs in Neon Functions, next to the database. It keeps no key: the gateway sends it with each question, and only
 * the one whose SHA-256 is in KEY_SHA256 goes through. It always calls the same address, MODEL_URL.
 */
import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (text) => createHash("sha256").update(text).digest();
const fail = (status, message) => Response.json({ error: { message } }, { status });

const bridge = {
  async fetch(request) {
    const { MODEL_URL, KEY_SHA256 } = process.env;
    if (!MODEL_URL || !KEY_SHA256) return fail(500, "The bridge is not set up");
    if (request.method !== "POST" || !new URL(request.url).pathname.endsWith("/chat/completions")) return fail(404, "Not found");
    const authorization = request.headers.get("authorization") ?? "";
    if (!timingSafeEqual(sha256(authorization.replace(/^Bearer /, "")), Buffer.from(KEY_SHA256, "hex"))) return fail(401, "Wrong key");

    let answer;
    try {
      answer = await fetch(`${MODEL_URL}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization },
        body: await request.text(),
        signal: AbortSignal.timeout(43_000),
      });
    } catch (err) {
      return fail(504, `The model did not answer: ${err.name}`);
    }
    const headers = { "content-type": answer.headers.get("content-type") ?? "application/json" };
    const wait = answer.headers.get("retry-after");
    if (wait) headers["retry-after"] = wait;
    return new Response(await answer.text(), { status: answer.status, headers });
  },
};

export default bridge;
