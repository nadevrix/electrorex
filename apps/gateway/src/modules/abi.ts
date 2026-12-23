import { getAddress, isAddress, parseAbiItem, type AbiFunction, type AbiParameter } from "viem";
import { ValidationError } from "./values.js";

const MAX_SIGNATURE_LENGTH = 300;

/** Parses "buy(uint256)" (write) or "priceOf(uint256) returns (uint256)" (read) into an ABI function. */
export function parseFunctionSignature(raw: unknown, mode: "read" | "write"): AbiFunction {
  const example = mode === "read" ? '"priceOf(uint256) returns (uint256)"' : '"buy(uint256)"';
  if (typeof raw !== "string" || !raw.trim() || raw.length > MAX_SIGNATURE_LENGTH) {
    throw new ValidationError(`function must be a Solidity signature such as ${example}.`);
  }
  const text = raw.trim().replace(/^function\s+/, "").replace(/;$/, "");
  const [head = "", returns] = text.split(/\breturns\b/);
  const signature = head.replace(/\b(external|public|view|pure|payable|nonpayable)\b/g, "").trim();
  if (!/^[A-Za-z_$][\w$]*\s*\(.*\)$/.test(signature)) {
    throw new ValidationError(`function must include its parameter types, such as ${example}.`);
  }
  if (mode === "read" && !returns) throw new ValidationError(`Add what the function returns, such as ${example}.`);
  const source = `function ${signature} ${mode === "read" ? `view returns ${returns!.trim()}` : "payable"}`;
  try {
    return parseAbiItem(source as string) as unknown as AbiFunction;
  } catch {
    throw new ValidationError(`'${raw}' is not a valid Solidity function signature. Example: ${example}.`);
  }
}

/** Converts JSON arguments to what the ABI encoder expects, with errors a board developer can act on. */
export function coerceArgs(fn: AbiFunction, raw: unknown): unknown[] {
  const args = raw === undefined || raw === null ? [] : raw;
  if (!Array.isArray(args)) throw new ValidationError("args must be a JSON array.");
  if (args.length !== fn.inputs.length) {
    throw new ValidationError(`${fn.name} takes ${fn.inputs.length} argument(s), but ${args.length} were sent.`);
  }
  return fn.inputs.map((input, i) => coerce(input, args[i], `args[${i}]`));
}

function coerce(param: AbiParameter, value: unknown, where: string): unknown {
  const bad = (expected: string) => new ValidationError(`${where} must be ${expected} (${param.type}).`);
  const array = /^(.*)\[(\d*)\]$/.exec(param.type);
  if (array) {
    if (!Array.isArray(value) || (array[2] && value.length !== Number(array[2]))) throw bad("an array");
    return value.map((v, i) => coerce({ ...param, type: array[1]! } as AbiParameter, v, `${where}[${i}]`));
  }
  if (param.type === "tuple") {
    const components = (param as { components?: readonly AbiParameter[] }).components ?? [];
    if (!Array.isArray(value) || value.length !== components.length) throw bad("an array with one value per field");
    const fields = components.map((c, i) => coerce(c, value[i], `${where}[${i}]`));
    // Named tuples are encoded from objects, unnamed ones from arrays.
    return components.every((c) => c.name) ? Object.fromEntries(components.map((c, i) => [c.name!, fields[i]])) : fields;
  }
  const int = /^(u?)int(\d*)$/.exec(param.type);
  if (int) {
    if (typeof value === "number" && !Number.isSafeInteger(value)) throw bad("a whole number; send large ones as text");
    if (typeof value !== "number" && !(typeof value === "string" && /^-?\d+$/.test(value))) throw bad("a whole number");
    const n = BigInt(value);
    const bits = BigInt(int[2] || "256");
    const [min, max] = int[1] ? [0n, 2n ** bits - 1n] : [-(2n ** (bits - 1n)), 2n ** (bits - 1n) - 1n];
    if (n < min || n > max) throw bad("a number in range");
    // The encoder takes a plain number up to 48 bits and a bigint above.
    return bits <= 48n ? Number(n) : n;
  }
  if (param.type === "address") return parseAddress(value, where);
  if (param.type === "bool") {
    if (typeof value !== "boolean") throw bad("true or false");
    return value;
  }
  if (param.type === "string") {
    if (typeof value !== "string") throw bad("text");
    return value;
  }
  if (param.type.startsWith("bytes")) {
    const size = Number(param.type.slice(5) || 0);
    if (typeof value !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(value) || (size && value.length !== 2 + size * 2)) {
      throw bad("a 0x… hex value of the right length");
    }
    return value;
  }
  throw new ValidationError(`${where}: type ${param.type} is not supported.`);
}

export function parseAddress(raw: unknown, field: string): `0x${string}` {
  // Lower-case input skips the checksum; mixed case with a wrong checksum is a typo.
  if (typeof raw !== "string" || !isAddress(raw)) throw new ValidationError(`${field} is not a valid address. Check for a typo.`);
  const address = getAddress(raw);
  if (/^0x0{40}$/.test(address)) throw new ValidationError(`${field} cannot be the zero address.`);
  return address;
}

export function toJsonSafe(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value ?? null, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}
