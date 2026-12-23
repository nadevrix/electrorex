/** The package only exposes its types to other runtimes, where it is empty. */
declare module "pg-cloudflare" {
  export class CloudflareSocket {
    constructor(ssl: boolean);
    write(data: Uint8Array | string, ...rest: unknown[]): true | void;
  }
}
