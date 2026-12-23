/**
 * Minimal shape of an incoming WebSocket message (structurally compatible
 * with WsMessage from contexts/SocketContext).
 */
export interface WsMessageLike {
  type: string;
  content?: unknown;
}

/**
 * Dispatch an incoming socket message to its handler map.
 * Unknown message types are ignored (no matching handler → no-op).
 */
export function dispatchSocketMessage(
  msg: WsMessageLike,
  handlers: Record<string, (content: unknown) => void>
): void {
  const handler = handlers[msg.type];
  if (handler) {
    handler(msg.content);
  }
}
