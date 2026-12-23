/** An open connection with a board, or with a bridge that speaks for several. */
export interface BoardSocket {
  isOpen(): boolean;
  send(text: string): void;
  close(code: number, reason: string): void;
}

/** The boards that are connected right now. */
export interface LiveBoards {
  addDevice(route: string, socket: BoardSocket): void;
  addServer(serverRoute: string, socket: BoardSocket): void;
  /** Forgets a socket and returns the device routes it was serving. */
  remove(socket: BoardSocket): string[];
  isConnected(route: string): boolean;
  /** Sends a frame to every socket serving `route`; returns how many received it. */
  send(route: string, frame: object): number;
  /** Closes the connections of a board, or of a whole server ("<username>/<server>"): their key is no longer valid. */
  disconnect(route: string): void;
  closeAll(): void;
}
