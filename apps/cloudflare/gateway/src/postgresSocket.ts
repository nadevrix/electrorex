import { CloudflareSocket } from "pg-cloudflare";

/**
 * The Postgres driver writes each query as five small messages and joins them with cork() and uncork(), which its
 * Cloudflare socket lacks. Sent one by one, the server waits some 50 ms for the rest; joined, a query takes 3 ms.
 */
export class PostgresSocket extends CloudflareSocket {
  private held: Buffer[] | null = null;

  cork(): void {
    this.held ??= [];
  }

  uncork(): void {
    const held = this.held;
    this.held = null;
    if (held?.length) this.write(Buffer.concat(held));
  }

  override write(data: Uint8Array | string, ...rest: unknown[]): true | void {
    if (!this.held) return super.write(data, ...rest);
    this.held.push(Buffer.from(data as Uint8Array));
    return true;
  }
}
