import { NextRequest, NextResponse } from "next/server";

function resolveGatewayOrigin(): string {
  const internalHostport = process.env.GATEWAY_INTERNAL_HOSTPORT?.trim();
  if (internalHostport) {
    return internalHostport.startsWith("http")
      ? internalHostport.replace(/\/$/, "")
      : `http://${internalHostport}`;
  }
  const explicit =
    process.env.GATEWAY_INTERNAL_URL?.trim() ||
    process.env.NEXT_PUBLIC_GATEWAY_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  return "http://127.0.0.1:4000";
}

async function proxyRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path } = await context.params;
  const targetUrl = `${resolveGatewayOrigin()}/v1/${path.join("/")}${req.nextUrl.search}`;

  const headers = new Headers();
  for (const key of [
    "authorization",
    "content-type",
    "x-electrorex-route",
    "x-electrorex-server",
    "x-electrorex-device",
    "x-electrorex-secret",
  ]) {
    const val = req.headers.get(key);
    if (val) headers.set(key, val);
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? await req.arrayBuffer() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
    });

    const outHeaders = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) outHeaders.set("content-type", contentType);
    const contentDisp = upstream.headers.get("content-disposition");
    if (contentDisp) outHeaders.set("content-disposition", contentDisp);

    const payload = await upstream.arrayBuffer();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Gateway unavailable: ${err.message}`
            : "Gateway unavailable",
      },
      { status: 502 }
    );
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(req, context);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(req, context);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(req, context);
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(req, context);
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(req, context);
}
