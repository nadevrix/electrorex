/** Command-line and environment configuration of the bridge. */

export interface PortMapping {
  /** Serial device path, e.g. `/dev/ttyUSB0`. */
  path: string;
  /** Full SP route, e.g. `alice/vending-north/sp1`. */
  route: string;
}

export interface BridgeConfig {
  gatewayUrl: string;
  /** `<username>/<server>` route used to authenticate in server mode. */
  serverRoute: string;
  serverKey: string;
  ports: PortMapping[];
  baudRate: number;
  simulate: boolean;
  /** SP used by `--simulate` when no port is mapped. */
  simulateRoute: string;
  queueSize: number;
  verbose: boolean;
}

export const USAGE = `Electrorex USB-serial <-> WebSocket bridge

Usage:
  electrorex-bridge --gateway wss://<host>/v1/connect --server <user>/<server> \\
                    --key srv_live_... --port /dev/ttyUSB0=<user>/<server>/sp1 [--port ...]

Options:
  --gateway <url>        Gateway WebSocket URL (env ELECTROREX_GATEWAY_WS,
                         default ws://localhost:4000/v1/connect)
  --server <route>       Server route <username>/<server> (env ELECTROREX_SERVER;
                         inferred from --port when omitted)
  --key <srv_live_...>   Server Key (env ELECTROREX_SERVER_KEY)
  --port <path>=<route>  Map a serial port to an SP route. Repeatable.
  --baud <n>             Serial baud rate (default 115200)
  --simulate             Interactive prompt that emits frames without hardware
  --simulate-sp <sp>     SP used by --simulate when no port is mapped (default sp1)
  --queue-size <n>       Max frames buffered while offline (default 1000)
  --verbose              Log every frame and the boards' debug output
  -h, --help             Show this help
`;

const SEGMENT = "[a-z0-9_-]{1,24}";
export const SERVER_ROUTE_PATTERN = new RegExp(`^${SEGMENT}/${SEGMENT}$`);
export const SP_ROUTE_PATTERN = new RegExp(`^${SEGMENT}/${SEGMENT}/${SEGMENT}$`);
export const SP_PATTERN = new RegExp(`^${SEGMENT}$`);

export class ConfigError extends Error {}

export function parseConfig(argv: string[], env: NodeJS.ProcessEnv): BridgeConfig | "help" {
  const ports: PortMapping[] = [];
  const values: Record<string, string> = {};
  const flags = new Set<string>();
  const valued = new Set(["--gateway", "--server", "--key", "--port", "--baud", "--simulate-sp", "--queue-size"]);

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i]!;
    if (raw === "-h" || raw === "--help") return "help";
    const [name, inline] = raw.includes("=") && raw.startsWith("--") ? [raw.slice(0, raw.indexOf("=")), raw.slice(raw.indexOf("=") + 1)] : [raw, undefined];
    if (valued.has(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined || value.startsWith("--")) throw new ConfigError(`${name} needs a value`);
      if (name === "--port") ports.push(parsePort(value));
      else values[name] = value;
    } else if (name === "--simulate" || name === "--verbose") {
      flags.add(name);
    } else {
      throw new ConfigError(`Unknown argument "${raw}"`);
    }
  }

  const gatewayUrl = values["--gateway"] ?? env.ELECTROREX_GATEWAY_WS ?? "ws://localhost:4000/v1/connect";
  if (!/^wss?:\/\//.test(gatewayUrl)) throw new ConfigError(`--gateway must be a ws:// or wss:// URL, got "${gatewayUrl}"`);

  const serverKey = values["--key"] ?? env.ELECTROREX_SERVER_KEY ?? "";
  if (!serverKey) throw new ConfigError("--key (or ELECTROREX_SERVER_KEY) is required");
  if (!serverKey.startsWith("srv_live_")) throw new ConfigError("--key must be a Server Key (srv_live_...)");

  const inferred = ports[0]?.route.split("/").slice(0, 2).join("/");
  const serverRoute = values["--server"] ?? env.ELECTROREX_SERVER ?? inferred ?? "";
  if (!SERVER_ROUTE_PATTERN.test(serverRoute)) {
    throw new ConfigError(`--server must look like <username>/<server>, got "${serverRoute}"`);
  }
  for (const port of ports) {
    if (!port.route.startsWith(`${serverRoute}/`)) {
      throw new ConfigError(`Port ${port.path} maps to ${port.route}, which is outside server ${serverRoute}`);
    }
  }
  if (new Set(ports.map((p) => p.path)).size !== ports.length) throw new ConfigError("Each serial port can be mapped only once");

  const simulate = flags.has("--simulate");
  if (!simulate && ports.length === 0) throw new ConfigError("Map at least one --port <path>=<route>, or use --simulate");

  const simulateSp = values["--simulate-sp"] ?? "sp1";
  if (!SP_PATTERN.test(simulateSp)) throw new ConfigError(`--simulate-sp must match ${SP_PATTERN}`);

  return {
    gatewayUrl,
    serverRoute,
    serverKey,
    ports,
    baudRate: positiveInt(values["--baud"] ?? "115200", "--baud"),
    simulate,
    simulateRoute: ports[0]?.route ?? `${serverRoute}/${simulateSp}`,
    queueSize: positiveInt(values["--queue-size"] ?? "1000", "--queue-size"),
    verbose: flags.has("--verbose"),
  };
}

function parsePort(value: string): PortMapping {
  const eq = value.lastIndexOf("=");
  const path = eq > 0 ? value.slice(0, eq) : "";
  const route = eq > 0 ? value.slice(eq + 1) : "";
  if (!path || !SP_ROUTE_PATTERN.test(route)) {
    throw new ConfigError(`--port expects <path>=<username>/<server>/<sp>, got "${value}"`);
  }
  return { path, route };
}

function positiveInt(value: string, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new ConfigError(`${name} must be a positive integer`);
  return n;
}
