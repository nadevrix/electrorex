/** Row types and the public JSON shapes of docs/04-platform-api.md. */

export interface EventRow {
  id: string;
  user_id: string;
  server_id: string;
  device_ref: string;
  event_id: string;
  route: string;
  server_slug: string;
  device_slug: string;
  device_wallet: string;
  device_id: string;
  chain: string;
  action: string;
  kind: string;
  subject: string;
  value: string;
  unit: string;
  data: Record<string, unknown>;
  contract_target: string | null;
  function_name: string | null;
  args: unknown[] | null;
  by_owner: boolean;
  status: string;
  tx_hash: string | null;
  explorer_url: string | null;
  error_message: string | null;
  nonce: string;
  created_at: Date | string;
  confirmed_at: Date | string | null;
}

export function eventToApi(r: EventRow) {
  return {
    id: r.id,
    event_id: r.event_id,
    route: r.route,
    server_slug: r.server_slug,
    device_slug: r.device_slug,
    device_wallet: r.device_wallet,
    device_id: r.device_id,
    chain: r.chain,
    action: r.action,
    kind: r.kind,
    subject: r.subject,
    value: r.value,
    unit: r.unit,
    contract_target: r.contract_target,
    function_name: r.function_name,
    args: r.args,
    by_owner: r.by_owner,
    data: r.data,
    status: r.status,
    tx_hash: r.tx_hash,
    explorer_url: r.explorer_url,
    error_message: r.error_message,
    created_at: r.created_at,
    confirmed_at: r.confirmed_at,
  };
}

export const EVENT_COLUMNS = `id, user_id, server_id, device_ref, event_id, route, server_slug, device_slug,
  device_wallet, device_id, chain, action, kind, subject, value, unit, data, contract_target, function_name,
  args, by_owner, status, tx_hash, explorer_url, error_message, nonce, created_at, confirmed_at`;

export interface CommandRow {
  id: string;
  route: string;
  action: string;
  params: Record<string, unknown>;
  status: string;
  ack_data: Record<string, unknown> | null;
  expires_at: Date | string;
  created_at: Date | string;
}

export function commandToApi(c: CommandRow) {
  return {
    id: c.id,
    action: c.action,
    params: c.params,
    status: c.status,
    ack_data: c.ack_data,
    expires_at: c.expires_at,
    created_at: c.created_at,
  };
}

/** CMD frame sent to devices (docs/02 §3.5). */
export function commandFrame(c: CommandRow) {
  return {
    t: "CMD",
    id: c.id,
    route: c.route,
    action: c.action,
    params: c.params,
    expires_at: Math.floor(new Date(c.expires_at).getTime() / 1000),
  };
}
