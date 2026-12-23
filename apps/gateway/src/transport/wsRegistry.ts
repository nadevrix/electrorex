import type { BoardSocket, LiveBoards } from "./liveBoards.js";

/**
 * In-memory index of authenticated hardware sockets: per device route, and per server
 * ("<username>/<server>") for bridges that multiplex several devices.
 */
export class WsRegistry implements LiveBoards {
  private readonly byRoute = new Map<string, Set<BoardSocket>>();
  private readonly byServer = new Map<string, Set<BoardSocket>>();

  private add(map: Map<string, Set<BoardSocket>>, key: string, ws: BoardSocket): void {
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    set.add(ws);
  }

  addDevice(route: string, ws: BoardSocket): void {
    this.add(this.byRoute, route, ws);
  }

  addServer(serverRoute: string, ws: BoardSocket): void {
    this.add(this.byServer, serverRoute, ws);
  }

  /** Removes a socket and returns the device routes it was serving. */
  remove(ws: BoardSocket): string[] {
    const routes: string[] = [];
    for (const [route, set] of this.byRoute) {
      if (set.delete(ws)) {
        routes.push(route);
        if (set.size === 0) this.byRoute.delete(route);
      }
    }
    for (const [key, set] of this.byServer) {
      if (set.delete(ws) && set.size === 0) this.byServer.delete(key);
    }
    return routes;
  }

  private sockets(route: string): BoardSocket[] {
    const server = route.split("/").slice(0, 2).join("/");
    return [...(this.byRoute.get(route) ?? []), ...(this.byServer.get(server) ?? [])];
  }

  isConnected(route: string): boolean {
    return this.sockets(route).some((ws) => ws.isOpen());
  }

  /** Sends a frame to every socket serving `route`; returns how many received it. */
  send(route: string, frame: object): number {
    const payload = JSON.stringify(frame);
    let sent = 0;
    for (const ws of this.sockets(route)) {
      if (ws.isOpen()) {
        ws.send(payload);
        sent++;
      }
    }
    return sent;
  }

  disconnect(route: string): void {
    const serving = [...this.byRoute, ...this.byServer].filter(([key]) => key === route || key.startsWith(`${route}/`));
    for (const ws of new Set(serving.flatMap(([, set]) => [...set]))) ws.close(4003, "Its key is no longer valid");
  }

  closeAll(): void {
    for (const set of [...this.byRoute.values(), ...this.byServer.values()]) {
      for (const ws of set) ws.close(1001, "Server shutting down");
    }
  }
}
