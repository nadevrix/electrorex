import type { WebSocket } from "ws";

export interface CommandEnvelope {
  id: string;
  route: string;
  action: string;
  sku: string;
  slot: number;
  paidAmount: string;
  currency: string;
  txHash: string | null;
  expiresAt: string;
  metadata?: Record<string, unknown>;
}

class WsRegistry {
  private deviceSockets = new Map<string, Set<WebSocket>>();
  private serverSockets = new Map<string, Set<WebSocket>>();

  addDeviceSocket(route: string, ws: WebSocket): void {
    if (!this.deviceSockets.has(route)) {
      this.deviceSockets.set(route, new Set());
    }
    this.deviceSockets.get(route)!.add(ws);
  }

  addServerSocket(serverRoute: string, ws: WebSocket): void {
    if (!this.serverSockets.has(serverRoute)) {
      this.serverSockets.set(serverRoute, new Set());
    }
    this.serverSockets.get(serverRoute)!.add(ws);
  }

  removeSocket(ws: WebSocket): string[] {
    const affectedRoutes: string[] = [];
    for (const [route, set] of this.deviceSockets.entries()) {
      if (set.delete(ws)) {
        affectedRoutes.push(route);
        if (set.size === 0) this.deviceSockets.delete(route);
      }
    }
    for (const [srv, set] of this.serverSockets.entries()) {
      if (set.delete(ws) && set.size === 0) {
        this.serverSockets.delete(srv);
      }
    }
    return affectedRoutes;
  }

  isRouteConnected(route: string): boolean {
    const devSet = this.deviceSockets.get(route);
    if (devSet && devSet.size > 0) return true;
    const parts = route.split("/");
    if (parts.length >= 2) {
      const srvSet = this.serverSockets.get(`${parts[0]}/${parts[1]}`);
      if (srvSet && srvSet.size > 0) return true;
    }
    return false;
  }

  private broadcastToRoute(route: string, payload: string): number {
    let sent = 0;
    const devSet = this.deviceSockets.get(route);
    if (devSet) {
      for (const ws of devSet) {
        if (ws.readyState === 1) {
          ws.send(payload);
          sent++;
        }
      }
    }

    const parts = route.split("/");
    if (parts.length >= 2) {
      const srvSet = this.serverSockets.get(`${parts[0]}/${parts[1]}`);
      if (srvSet) {
        for (const ws of srvSet) {
          if (ws.readyState === 1) {
            ws.send(payload);
            sent++;
          }
        }
      }
    }
    return sent;
  }

  pushCommand(route: string, deviceWallet: string, cmd: CommandEnvelope): number {
    const payload = JSON.stringify({
      t: "CMD",
      id: cmd.id,
      route,
      action: cmd.action,
      sku: cmd.sku,
      slot: cmd.slot,
      paid_amount: cmd.paidAmount,
      currency: cmd.currency,
      tx: cmd.txHash,
      item: {
        sku: cmd.sku,
        slot: cmd.slot,
        qty: 1,
        paid_amount: cmd.paidAmount,
        currency: cmd.currency,
      },
      chain: {
        tx: cmd.txHash,
        device_wallet: deviceWallet,
      },
      metadata: cmd.metadata ?? {},
      expires_at: Math.floor(new Date(cmd.expiresAt).getTime() / 1000),
    });
    return this.broadcastToRoute(route, payload);
  }

  pushTxResult(
    route: string,
    result: {
      eventId: string;
      status: string;
      txHash: string | null;
      deviceWallet: string;
      explorerUrl: string | null;
    }
  ): number {
    const payload = JSON.stringify({
      t: "TX_RESULT",
      id: result.eventId,
      route,
      status: result.status,
      tx: result.txHash,
      device_wallet: result.deviceWallet,
      explorer_url: result.explorerUrl,
    });
    return this.broadcastToRoute(route, payload);
  }
}

export const wsRegistry = new WsRegistry();
