import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import React from 'react';

// Custom type for EventListener to fix ESLint
type CustomEventListener = (event: Event) => void;

export type WsMessageType =
  | 'backgroundMusicChange'
  | 'backgroundMusicStop'
  | 'playSoundboardSound'
  | 'ambianceStatusUpdate'
  | 'message'
  | 'subscribed'
  | 'participantJoined'
  | 'participantLeft'
  | 'requestStatus'
  | 'statusRequest'
  | 'statusResponse'
  | 'unsubscribe'
  | 'error'
  | 'setLeader'
  | 'getLeaderStatus'
  | 'leaderChange'
  | 'leaderStatus'
  | 'setPlaylist'
  | 'getPlaylist'
  | 'playlistStatus'
  | 'trackEnded'
  | 'updatePseudo';

export interface WsMessage {
  type: WsMessageType;
  id?: string;
  content?: unknown;
  message?: string;
  participants?: Array<{ pseudo: string | null; isAnonymous: boolean; id: string }>;
  participant?: { pseudo: string | null; isAnonymous: boolean; id: string };
  participantId?: string;
  pseudo?: string;
}

type MessageHandler = (msg: WsMessage) => void;

interface SocketContextValue {
  connected: boolean;
  sessionId: string | null;
  statusMessage: string;
  participants: Array<{ pseudo: string | null; isAnonymous: boolean; id: string }>;
  participantId: string | null;
  subscribe: (id: string) => void;
  disconnect: () => void;
  send: (msg: Record<string, unknown>) => void;
  addMessageHandler: (handler: MessageHandler) => () => void;
  updatePseudo: (pseudo: string | null) => void;
}

const SocketContext = createContext<SocketContextValue | null>(null);

interface WsLocation {
  hostname: string;
  port: string;
  protocol: string;
}

interface WsEnv {
  VITE_WS_PORT?: string;
  VITE_WS_PATH?: string;
  VITE_WS_HOST?: string;
}

/**
 * Compute the WebSocket endpoint from the page location and env overrides.
 * Extracted as a pure function so every branch is unit-testable.
 * VITE_WS_PORT / VITE_WS_PATH / VITE_WS_HOST can be set in .env to override defaults.
 * For any non-local deployment, set these in your environment's .env file.
 */
export function computeWsUrl(
  loc: WsLocation,
  env: WsEnv
): { url: string; port: number; host: string; path: string } {
  const isLocalhost = loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';
  const protocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsPortEnv = env.VITE_WS_PORT ? Number(env.VITE_WS_PORT) : null;
  const wsPath = env.VITE_WS_PATH ?? '';
  const wsHost = env.VITE_WS_HOST || loc.hostname;

  let wsPort: number;
  if (isLocalhost) {
    wsPort = wsPortEnv ?? 3001;
  } else {
    const httpPort = Number(loc.port) || (protocol === 'wss:' ? 443 : 80);
    wsPort = wsPortEnv ?? httpPort + 1;
  }

  return {
    url: `${protocol}//${wsHost}:${wsPort}${wsPath}`,
    port: wsPort,
    host: wsHost,
    path: wsPath,
  };
}

const wsConfig = computeWsUrl(globalThis.location, import.meta.env as unknown as WsEnv);
const WS_URL = wsConfig.url;
const wsPort = wsConfig.port;
const wsHost = wsConfig.host;

// WebSocket URL: ${WS_URL}

const RECONNECT_MS = 5000;
const HEARTBEAT_MS = 30_000;

export function SocketProvider({
  children,
}: Readonly<{ children: ReactNode }>): React.ReactElement {
  const wsRef = useRef<WebSocket | null>(null);
  const handlersRef = useRef<Set<MessageHandler>>(new Set());
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldReconnectRef = useRef(true);
  // ID to subscribe to on next open (set by subscribe() when WS isn't ready yet)
  const pendingIdRef = useRef<string | null>(null);
  // Holds the latest connect() so handleConnectionClose can schedule a reconnect
  // without referencing connect before its declaration
  // istanbul ignore next -- placeholder replaced by the mount effect before any deferred reconnect can fire
  const connectRef = useRef<() => void>(() => {});

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Initializing session manager...');
  const [participants, setParticipants] = useState<
    Array<{ pseudo: string | null; isAnonymous: boolean; id: string }>
  >([]);
  const [participantId, setParticipantId] = useState<string | null>(null);
  // Refs mirror sessionId/participantId so callbacks (connect chain) can read the
  // latest values without changing identity — otherwise the mount effect would
  // re-run on every session change and close the socket.
  const sessionIdRef = useRef<string | null>(null);
  const participantIdRef = useRef<string | null>(null);

  const clearHeartbeat = () => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
    }
    heartbeatRef.current = null;
  };

  const setupHeartbeat = useCallback((ws: WebSocket) => {
    clearHeartbeat();
    heartbeatRef.current = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, HEARTBEAT_MS);
  }, []);

  const handleSubscription = useCallback(
    (ws: WebSocket, subscriptionParticipants: Array<{ id: string }>) => {
      // Request background music status from first participant
      if (ws.readyState === WebSocket.OPEN && subscriptionParticipants.length > 0) {
        const firstParticipantId = subscriptionParticipants[0].id;

        ws.send(
          JSON.stringify({
            type: 'requestStatus',
            id: sessionIdRef.current,
            content: {
              type: 'backgroundMusic',
              targetParticipantId: firstParticipantId,
            },
          })
        );

        // Request ambiance status from first participant
        ws.send(
          JSON.stringify({
            type: 'requestStatus',
            id: sessionIdRef.current,
            content: {
              type: 'ambiance',
              targetParticipantId: firstParticipantId,
            },
          })
        );
      }
    },
    []
  );

  const handleSubscribedMessage = useCallback(
    (data: WsMessage) => {
      sessionIdRef.current = data.id ?? null;
      setSessionId(data.id ?? null);
      setStatusMessage(`Joined session: ${data.id ?? ''}`);

      if (data.participantId) {
        participantIdRef.current = data.participantId;
        setParticipantId(data.participantId);
        localStorage.setItem('wsParticipantId', data.participantId);
      }

      if (data.participants) {
        setParticipants(data.participants);
        // Request status from first participant if available (excluding ourselves)
        if (data.participants.length > 0 && data.id) {
          const currentWs = wsRef.current;
          /* istanbul ignore else -- wsRef is assigned on connect and never reset to null */
          if (currentWs) {
            // Filter out our own participant ID to avoid requesting status from ourselves
            const otherParticipants = data.participants.filter((p) => p.id !== data.participantId);
            if (otherParticipants.length > 0) {
              handleSubscription(currentWs, otherParticipants);
            }
          }
        }
      }

      // Clean up URL parameter after successful subscription
      const urlParams = new URLSearchParams(globalThis.location.search);
      const urlId = urlParams.get('sessionId');
      if (urlId) {
        urlParams.delete('sessionId');
        globalThis.history.replaceState(
          {},
          '',
          globalThis.location.pathname + (urlParams.toString() ? `?${urlParams}` : '')
        );
      }
    },
    [handleSubscription]
  );

  const handleParticipantJoined = useCallback((data: WsMessage) => {
    if (data.participant !== undefined) {
      const participant = data.participant; // TypeScript now knows `participant` is defined
      setParticipants((prev) => [
        ...prev,
        {
          pseudo: participant.pseudo ?? null,
          isAnonymous: participant.isAnonymous ?? false,
          id: participant.id,
        },
      ]);
      setStatusMessage(`New participant joined: ${participant.pseudo || 'Anonymous'}`);
    }
  }, []);

  const handleParticipantLeft = useCallback((data: WsMessage) => {
    if (data.participantId) {
      setParticipants((prev) => prev.filter((p) => p.id !== data.participantId));
      setStatusMessage('A participant left the session');
    }
  }, []);

  const handlePseudoUpdate = useCallback((data: WsMessage) => {
    if (data.participantId && data.pseudo !== undefined) {
      setParticipants((prev) =>
        prev.map((p) =>
          p.id === data.participantId
            ? {
                ...p,
                pseudo: data.pseudo ?? null,
                isAnonymous: !data.pseudo,
              }
            : p
        )
      );
    }
  }, []);

  const handleMessage = useCallback(
    (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data as string) as WsMessage;

        // Route message to appropriate handler
        switch (data.type) {
          case 'subscribed':
            handleSubscribedMessage(data);
            break;
          case 'participantJoined':
            handleParticipantJoined(data);
            break;
          case 'participantLeft':
            handleParticipantLeft(data);
            break;
          case 'updatePseudo':
            handlePseudoUpdate(data);
            break;
          default:
            break;
        }

        // Notify all handlers
        handlersRef.current.forEach((h) => h(data));
      } catch {
        /* ignore parse errors */
      }
    },
    [handleSubscribedMessage, handleParticipantJoined, handleParticipantLeft, handlePseudoUpdate]
  );

  const handleConnectionClose = useCallback(() => {
    setConnected(false);
    setStatusMessage(
      sessionIdRef.current
        ? `Session active. Reconnecting to server (${wsHost}:${wsPort})...`
        : `Disconnected. Reconnecting to ${wsHost}:${wsPort}...`
    );
    clearHeartbeat();

    if (shouldReconnectRef.current) {
      reconnectRef.current = setTimeout(() => connectRef.current(), RECONNECT_MS);
    }
  }, []);

  const handleConnectionError = useCallback(() => {
    setStatusMessage(`Connection error to ${wsHost}:${wsPort}. Retrying...`);
    /* istanbul ignore else -- wsRef is assigned on connect and never reset to null */
    if (wsRef.current) {
      wsRef.current.close();
    }
  }, []);

  const getSessionIdToJoin = useCallback((): string | null => {
    // Priority: pending subscribe call > URL param > localStorage
    const urlParams = new URLSearchParams(globalThis.location.search);
    const urlId = urlParams.get('sessionId');

    // If URL param is present, use it and clean it up after successful subscription
    if (urlId) {
      // Store the URL ID to use it, but don't clean up yet
      return urlId;
    }

    // Fallback to pending subscribe call or localStorage
    return pendingIdRef.current ?? localStorage.getItem('lastJoinId');
  }, []);

  const sendSubscriptionRequest = useCallback((ws: WebSocket, targetSessionId: string) => {
    const userPseudo = localStorage.getItem('userPseudo') || null;
    const storedParticipantId =
      localStorage.getItem('pendingParticipantId') ||
      localStorage.getItem('wsParticipantId') ||
      null;

    ws.send(
      JSON.stringify({
        type: 'subscribe',
        id: targetSessionId,
        pseudo: userPseudo,
        participantId: storedParticipantId,
      })
    );

    // Clean up pending IDs
    pendingIdRef.current = null;
    localStorage.removeItem('pendingParticipantId');
  }, []);

  const connect = useCallback((): void => {
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    // Set a timeout for connection
    const connectionTimeout = setTimeout(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        setStatusMessage('Connection timeout. Retrying...');
        ws.close();
      }
    }, 3000);

    const handleOpen = () => {
      clearTimeout(connectionTimeout);
      setConnected(true);
      setStatusMessage(
        `Connected to session server (${wsHost}:${wsPort}). Ready to join or create a session.`
      );
      setupHeartbeat(ws);

      const sessionIdToJoin = getSessionIdToJoin();
      if (sessionIdToJoin) {
        sendSubscriptionRequest(ws, sessionIdToJoin);
      }
    };

    ws.onopen = handleOpen;
    ws.onmessage = handleMessage;
    ws.onclose = handleConnectionClose;
    ws.onerror = handleConnectionError;
  }, [
    handleMessage,
    handleConnectionClose,
    handleConnectionError,
    getSessionIdToJoin,
    sendSubscriptionRequest,
    setupHeartbeat,
  ]);

  // Keep the reconnect target up to date with the latest connect callback
  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    // Add a small delay to ensure page is fully loaded before connecting
    const connectionTimeout = setTimeout(() => {
      shouldReconnectRef.current = true;
      connect();
    }, 1000); // 500ms delay

    // Listen for pseudo updates from AuthContext
    const handlePseudoUpdated = (event: CustomEvent) => {
      const pseudo = event.detail?.pseudo;
      const sid = sessionIdRef.current;
      const pid = participantIdRef.current;
      if (pseudo !== undefined && sid && pid) {
        // Update local storage
        if (pseudo) {
          localStorage.setItem('userPseudo', pseudo);
        } else {
          localStorage.removeItem('userPseudo');
        }

        // Send update to server if connected
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'updatePseudo',
              id: sid,
              participantId: pid,
              pseudo: pseudo,
            })
          );
        }

        // Update local participants state
        setParticipants((prev) =>
          prev.map((p) =>
            p.id === pid
              ? {
                  ...p,
                  pseudo: pseudo ?? null,
                  isAnonymous: !pseudo,
                }
              : p
          )
        );
      }
    };

    window.addEventListener('pseudoUpdated', handlePseudoUpdated as CustomEventListener);

    return () => {
      shouldReconnectRef.current = false;
      clearTimeout(connectionTimeout);
      clearHeartbeat();
      if (reconnectRef.current) {
        clearTimeout(reconnectRef.current);
      }
      wsRef.current?.close();
      window.removeEventListener('pseudoUpdated', handlePseudoUpdated as CustomEventListener);
    };
  }, [connect]);

  const subscribe = useCallback((id: string) => {
    localStorage.setItem('lastJoinId', id);

    // Get stored participant ID for reconnection, or generate a new one
    const storedParticipantId = localStorage.getItem('wsParticipantId');
    const participantIdToUse = storedParticipantId || Math.random().toString(36).substring(2, 10);
    const userPseudo = localStorage.getItem('userPseudo');

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'subscribe',
          id: id,
          pseudo: userPseudo,
          participantId: participantIdToUse,
        })
      );
    } else {
      // WS is connecting — queue it; onopen will send it
      pendingIdRef.current = id;
      // Store the participant ID to use when connection opens
      localStorage.setItem('pendingParticipantId', participantIdToUse);
    }
  }, []);

  const disconnect = useCallback(() => {
    // Clear session state but keep the WS alive for future subscriptions
    localStorage.removeItem('lastJoinId');
    localStorage.removeItem('wsParticipantId');
    pendingIdRef.current = null;
    sessionIdRef.current = null;
    participantIdRef.current = null;
    setSessionId(null);
    setParticipantId(null);
    setParticipants([]);
    setStatusMessage('Left session.');

    // Notify server about leaving the session
    const shouldNotifyServer =
      sessionId && wsRef.current?.readyState === WebSocket.OPEN && participantId;
    if (shouldNotifyServer) {
      const unsubscribeMessage = JSON.stringify({
        type: 'unsubscribe',
        id: sessionId,
        participantId: participantId,
      });

      try {
        wsRef.current?.send(unsubscribeMessage);
      } catch {
        /* ignore errors */
      }
    }
  }, [sessionId, participantId]);

  const send = useCallback((msg: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const addMessageHandler = useCallback((handler: MessageHandler) => {
    handlersRef.current.add(handler);
    return () => handlersRef.current.delete(handler);
  }, []);

  const updatePseudo = useCallback(
    (pseudo: string | null) => {
      if (!sessionId || !participantId) {
        return;
      }

      // Update local storage
      if (pseudo) {
        localStorage.setItem('userPseudo', pseudo);
      } else {
        localStorage.removeItem('userPseudo');
      }

      // Send update to server
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'updatePseudo',
            id: sessionId,
            participantId: participantId,
            pseudo: pseudo,
          })
        );
      }

      // Update local participants state
      setParticipants((prev) =>
        prev.map((p) =>
          p.id === participantId
            ? {
                ...p,
                pseudo: pseudo,
                isAnonymous: !pseudo,
              }
            : p
        )
      );
    },
    [sessionId, participantId]
  );

  const contextValue = useMemo(
    () => ({
      connected,
      sessionId,
      statusMessage,
      participants,
      participantId,
      subscribe,
      disconnect,
      send,
      addMessageHandler,
      updatePseudo,
    }),
    [
      connected,
      sessionId,
      statusMessage,
      participants,
      participantId,
      subscribe,
      disconnect,
      send,
      addMessageHandler,
      updatePseudo,
    ]
  );

  return <SocketContext.Provider value={contextValue}>{children}</SocketContext.Provider>;
}

export function useSocketContext(): SocketContextValue {
  const ctx = useContext(SocketContext);
  if (!ctx) {
    throw new Error('useSocketContext must be used within SocketProvider');
  }
  return ctx;
}
