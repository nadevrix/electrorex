/**
 * Cloudflare decides where an object lives the first time that its name is used, and never moves it. The one with
 * this name is in Virginia, next to the database: a query takes 3 ms. With another name it may be 25 ms away.
 */
const PLACE = "g2";

export interface GatewayEnv {
  GATEWAY: DurableObjectNamespace;
}

/** Passes a request to the gateway untouched: the boards sign the exact path and body. */
export async function toGateway(request: Request, env: GatewayEnv): Promise<Response> {
  try {
    return await env.GATEWAY.getByName(PLACE, { locationHint: "enam" }).fetch(request);
  } catch (err) {
    console.error("gateway", err);
    return Response.json({ error: "The gateway does not answer. Try again in a minute." }, { status: 502 });
  }
}
