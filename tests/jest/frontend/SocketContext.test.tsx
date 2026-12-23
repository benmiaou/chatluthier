/**
 * SocketContext tests — WS lifecycle: connect, subscribe (immediate + queued),
 * message routing (subscribed/participantJoined/Left/updatePseudo), handlers,
 * send/disconnect/updatePseudo, malformed messages, reconnect.
 */

import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { SocketProvider, useSocketContext } from '../../../src/contexts/SocketContext';

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  closed = false;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  // test helpers
  simulateOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  simulateMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  simulateRawMessage(raw: string) {
    this.onmessage?.({ data: raw });
  }
}

(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;

function setup() {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SocketProvider>{children}</SocketProvider>
  );
  return renderHook(() => useSocketContext(), { wrapper });
}

const lastWs = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1];

describe('SocketContext', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    localStorage.clear();
    jest.clearAllMocks();
  });

  it('connects after the initial delay and reports connected on open', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    expect(result.current.connected).toBe(false);
    act(() => lastWs().simulateOpen());
    expect(result.current.connected).toBe(true);
    expect(result.current.statusMessage).toContain('Connected');
  });

  it('subscribe() sends a subscribe message when the socket is open', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() => result.current.subscribe('session-42'));
    const msg = JSON.parse(lastWs().sent[0]);
    expect(msg.type).toBe('subscribe');
    expect(msg.id).toBe('session-42');
    expect(localStorage.getItem('lastJoinId')).toBe('session-42');
  });

  it('subscribe() while connecting queues the id and sends it on open', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => result.current.subscribe('queued-session'));
    expect(lastWs().sent).toHaveLength(0);
    act(() => lastWs().simulateOpen());
    const msg = JSON.parse(lastWs().sent[0]);
    expect(msg).toMatchObject({ type: 'subscribe', id: 'queued-session' });
  });

  it('joins from lastJoinId in localStorage on open', async () => {
    localStorage.setItem('lastJoinId', 'stored-session');
    setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    expect(JSON.parse(lastWs().sent[0])).toMatchObject({ type: 'subscribe', id: 'stored-session' });
  });

  it('handles "subscribed": sets session/participant, participants, cleans URL param', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 'sess-1',
        participantId: 'p1',
        participants: [
          { id: 'p1', pseudo: 'alice', isAnonymous: false },
          { id: 'p2', pseudo: null, isAnonymous: true },
        ],
      })
    );
    expect(result.current.sessionId).toBe('sess-1');
    expect(result.current.participantId).toBe('p1');
    expect(result.current.participants).toHaveLength(2);
    expect(localStorage.getItem('wsParticipantId')).toBe('p1');
  });

  it('participantJoined / participantLeft update the participants list', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 's',
        participantId: 'p1',
        participants: [{ id: 'p1', pseudo: 'a', isAnonymous: false }],
      })
    );
    act(() =>
      lastWs().simulateMessage({
        type: 'participantJoined',
        participant: { id: 'p2', pseudo: 'bob', isAnonymous: false },
      })
    );
    expect(result.current.participants.map((p) => p.id)).toEqual(['p1', 'p2']);
    act(() => lastWs().simulateMessage({ type: 'participantLeft', participantId: 'p1' }));
    expect(result.current.participants.map((p) => p.id)).toEqual(['p2']);
  });

  it('updatePseudo message renames the participant and marks anonymous when null', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 's',
        participantId: 'p1',
        participants: [{ id: 'p1', pseudo: 'a', isAnonymous: false }],
      })
    );
    act(() =>
      lastWs().simulateMessage({ type: 'updatePseudo', participantId: 'p1', pseudo: null })
    );
    expect(result.current.participants[0]).toMatchObject({ pseudo: null, isAnonymous: true });
  });

  it('routes every message to addMessageHandler subscribers and supports unsubscribe', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    const handler = jest.fn();
    const remove = result.current.addMessageHandler(handler);
    act(() =>
      lastWs().simulateMessage({ type: 'playSoundboardSound', content: { filename: 'x.mp3' } })
    );
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'playSoundboardSound' }));
    remove();
    act(() =>
      lastWs().simulateMessage({ type: 'playSoundboardSound', content: { filename: 'y.mp3' } })
    );
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores malformed JSON messages without crashing', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    const handler = jest.fn();
    result.current.addMessageHandler(handler);
    act(() => lastWs().simulateRawMessage('not-json{{{'));
    expect(handler).not.toHaveBeenCalled();
    expect(result.current.connected).toBe(true);
  });

  it('send() only transmits when the socket is OPEN', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => result.current.send({ type: 'message', id: 'x' }));
    expect(lastWs().sent).toHaveLength(0); // still CONNECTING
    act(() => lastWs().simulateOpen());
    act(() => result.current.send({ type: 'message', id: 'x' }));
    expect(lastWs().sent).toHaveLength(1);
  });

  it('disconnect() sends unsubscribe and clears session state', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 's',
        participantId: 'p1',
        participants: [{ id: 'p1', pseudo: 'a', isAnonymous: false }],
      })
    );
    act(() => result.current.disconnect());
    const msg = JSON.parse(lastWs().sent[lastWs().sent.length - 1]);
    expect(msg).toMatchObject({ type: 'unsubscribe', id: 's', participantId: 'p1' });
    expect(result.current.sessionId).toBeNull();
    expect(result.current.participants).toEqual([]);
  });

  it('updatePseudo() sends updatePseudo over WS and updates local state', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 's',
        participantId: 'p1',
        participants: [{ id: 'p1', pseudo: 'a', isAnonymous: false }],
      })
    );
    act(() => result.current.updatePseudo('newname'));
    const msg = JSON.parse(lastWs().sent[lastWs().sent.length - 1]);
    expect(msg).toMatchObject({ type: 'updatePseudo', pseudo: 'newname', participantId: 'p1' });
    expect(result.current.participants[0].pseudo).toBe('newname');
    expect(localStorage.getItem('userPseudo')).toBe('newname');
  });

  it('updatePseudo() is a no-op without a session', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() => result.current.updatePseudo('x'));
    expect(lastWs().sent).toHaveLength(0);
  });

  it('marks disconnected and schedules a reconnect when the socket closes', async () => {
    jest.useFakeTimers();
    try {
      const { result } = setup();
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      expect(FakeWebSocket.instances).toHaveLength(1);
      act(() => lastWs().simulateOpen());
      expect(result.current.connected).toBe(true);
      act(() => lastWs().close());
      expect(result.current.connected).toBe(false);
      expect(result.current.statusMessage).toContain('Reconnecting');
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(FakeWebSocket.instances).toHaveLength(2); // reconnected
    } finally {
      jest.useRealTimers();
    }
  });

  it('throws when useSocketContext is used outside the provider', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useSocketContext())).toThrow(
      'useSocketContext must be used within SocketProvider'
    );
    spy.mockRestore();
  });
});

describe('SocketContext - remaining branches', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    localStorage.clear();
    jest.clearAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('sends a heartbeat ping every 30s while open', async () => {
    jest.useFakeTimers();
    try {
      const { result } = setup();
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      expect(FakeWebSocket.instances).toHaveLength(1);
      act(() => lastWs().simulateOpen());
      expect(result.current.connected).toBe(true);
      act(() => {
        jest.advanceTimersByTime(30000);
      });
      expect(lastWs().sent).toContain(JSON.stringify({ type: 'ping' }));
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes the socket when the connection times out (not OPEN within 3s)', async () => {
    jest.useFakeTimers();
    try {
      setup();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(FakeWebSocket.instances).toHaveLength(1);
      expect(lastWs().readyState).toBe(FakeWebSocket.CONNECTING);
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(lastWs().closed).toBe(true);
      // reconnect is scheduled
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(FakeWebSocket.instances).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports a connection error and closes the socket on error', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() => {
      lastWs().onerror?.();
    });
    // handleConnectionError closes the socket; the subsequent onclose overwrites the message
    expect(lastWs().closed).toBe(true);
    expect(result.current.connected).toBe(false);
    expect(result.current.statusMessage).toContain('Reconnecting');
  });

  it('joins from the ?sessionId= URL param on open and cleans the URL after subscribed', async () => {
    window.history.replaceState({}, '', '/?sessionId=URLSESS');
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    const subscribeMsg = lastWs()
      .sent.map((s) => JSON.parse(s))
      .find((m) => m.type === 'subscribe');
    expect(subscribeMsg?.id).toBe('URLSESS');
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 'URLSESS',
        participantId: 'p-url',
        participants: [{ id: 'p-url', pseudo: null, isAnonymous: true }],
      })
    );
    expect(result.current.sessionId).toBe('URLSESS');
    expect(new URLSearchParams(window.location.search).get('sessionId')).toBeNull();
  });

  it('forwards pseudoUpdated window events to the server and local state', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 'S1',
        participantId: 'p1',
        participants: [{ id: 'p1', pseudo: null, isAnonymous: true }],
      })
    );
    const sentBefore = lastWs().sent.length;
    // undefined pseudo -> no-op
    act(() => {
      window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: {} }));
    });
    expect(lastWs().sent).toHaveLength(sentBefore);
    // set pseudo
    act(() => {
      window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: { pseudo: 'Bob' } }));
    });
    const msg = lastWs()
      .sent.map((s) => JSON.parse(s))
      .find((m) => m.type === 'updatePseudo');
    expect(msg).toMatchObject({ id: 'S1', participantId: 'p1', pseudo: 'Bob' });
    expect(localStorage.getItem('userPseudo')).toBe('Bob');
    expect(result.current.participants.find((p) => p.id === 'p1')?.pseudo).toBe('Bob');
    // clear pseudo
    act(() => {
      window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: { pseudo: null } }));
    });
    expect(localStorage.getItem('userPseudo')).toBeNull();
    expect(result.current.participants.find((p) => p.id === 'p1')?.isAnonymous).toBe(true);
  });

  it('updatePseudo(null) clears localStorage while in a session', async () => {
    localStorage.setItem('userPseudo', 'Old');
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 'S1',
        participantId: 'p1',
        participants: [{ id: 'p1', pseudo: 'Old', isAnonymous: false }],
      })
    );
    act(() => result.current.updatePseudo(null));
    expect(localStorage.getItem('userPseudo')).toBeNull();
    const msg = lastWs()
      .sent.map((s) => JSON.parse(s))
      .find((m) => m.type === 'updatePseudo');
    expect(msg?.pseudo).toBeNull();
  });
});

describe('SocketContext - branch fallbacks', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    localStorage.clear();
    jest.clearAllMocks();
    window.history.replaceState({}, '', '/');
  });

  async function openAndSubscribe(msg: Record<string, unknown> = {}) {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 'S1',
        participantId: 'p1',
        participants: [
          { id: 'p1', pseudo: 'Alice', isAnonymous: false },
          { id: 'p2', pseudo: null, isAnonymous: true },
        ],
        ...msg,
      })
    );
    return result;
  }

  it('subscribed without id/participantId/participants falls back to null/empty', async () => {
    const result = await openAndSubscribe({
      id: undefined,
      participantId: undefined,
      participants: undefined,
    });
    expect(result.current.sessionId).toBeNull();
    expect(result.current.participantId).toBeNull();
    expect(result.current.participants).toEqual([]);
    expect(result.current.statusMessage).toBe('Joined session: ');
  });

  it('subscribed with empty participants skips the requestStatus fan-out', async () => {
    const result = await openAndSubscribe({ participants: [] });
    expect(result.current.sessionId).toBe('S1');
    const statusReqs = lastWs()
      .sent.map((s) => JSON.parse(s))
      .filter((m) => m.type === 'requestStatus');
    expect(statusReqs).toHaveLength(0);
  });

  it('keeps other URL params when cleaning ?sessionId= after subscribed', async () => {
    window.history.replaceState({}, '', '/?foo=bar&sessionId=URLSESS');
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 'URLSESS',
        participantId: 'p',
        participants: [],
      })
    );
    expect(result.current.sessionId).toBe('URLSESS');
    const params = new URLSearchParams(window.location.search);
    expect(params.get('sessionId')).toBeNull();
    expect(params.get('foo')).toBe('bar');
  });

  it('participantJoined without participant and with blank pseudo', async () => {
    const result = await openAndSubscribe();
    act(() => lastWs().simulateMessage({ type: 'participantJoined' }));
    act(() =>
      lastWs().simulateMessage({
        type: 'participantJoined',
        participant: { id: 'p3', pseudo: '', isAnonymous: undefined },
      })
    );
    const p3 = result.current.participants.find((p) => p.id === 'p3');
    expect(p3).toMatchObject({ pseudo: '', isAnonymous: false });
    expect(result.current.statusMessage).toBe('New participant joined: Anonymous');
  });

  it('participantLeft without participantId is ignored', async () => {
    const result = await openAndSubscribe();
    const before = result.current.participants.length;
    act(() => lastWs().simulateMessage({ type: 'participantLeft' }));
    expect(result.current.participants).toHaveLength(before);
    act(() => lastWs().simulateMessage({ type: 'participantLeft', participantId: 'p2' }));
    expect(result.current.participants.find((p) => p.id === 'p2')).toBeUndefined();
  });

  it('updatePseudo message without pseudo key leaves the participant unchanged', async () => {
    const result = await openAndSubscribe();
    act(() => lastWs().simulateMessage({ type: 'updatePseudo', participantId: 'p2' }));
    expect(result.current.participants.find((p) => p.id === 'p2')?.pseudo).toBeNull();
    act(() =>
      lastWs().simulateMessage({ type: 'updatePseudo', participantId: 'p2', pseudo: 'Bob' })
    );
    expect(result.current.participants.find((p) => p.id === 'p2')?.pseudo).toBe('Bob');
    // other participants untouched (map false side)
    expect(result.current.participants.find((p) => p.id === 'p1')?.pseudo).toBe('Alice');
  });

  it('disconnect() without a session is a no-op on the wire', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() => result.current.disconnect());
    expect(lastWs().sent.filter((s) => s.includes('unsubscribe'))).toHaveLength(0);
    expect(result.current.sessionId).toBeNull();
  });

  it('updatePseudo() with a closed socket updates local state but sends nothing', async () => {
    const result = await openAndSubscribe();
    act(() => {
      lastWs().readyState = FakeWebSocket.CLOSED;
    });
    act(() => result.current.updatePseudo('Alice2'));
    expect(lastWs().sent.filter((s) => s.includes('updatePseudo'))).toHaveLength(0);
    expect(result.current.participants.find((p) => p.id === 'p1')?.pseudo).toBe('Alice2');
  });

  it('pseudoUpdated event with a closed socket skips the wire send but updates local state', async () => {
    await openAndSubscribe();
    act(() => {
      lastWs().readyState = FakeWebSocket.CLOSED;
    });
    act(() => {
      window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: { pseudo: 'Zed' } }));
    });
    expect(lastWs().sent.filter((s) => s.includes('updatePseudo'))).toHaveLength(0);
    expect(localStorage.getItem('userPseudo')).toBe('Zed');
  });

  it('heartbeat interval skips the ping when the socket is not OPEN', async () => {
    jest.useFakeTimers();
    try {
      setup();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      act(() => lastWs().simulateOpen());
      // force a non-OPEN state without triggering onclose (which clears the heartbeat)
      act(() => {
        lastWs().readyState = FakeWebSocket.CONNECTING;
      });
      act(() => {
        jest.advanceTimersByTime(30000);
      });
      expect(lastWs().sent).not.toContain(JSON.stringify({ type: 'ping' }));
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('SocketContext — final branch coverage', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    localStorage.clear();
    jest.clearAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('ignores the subscription-status request when the socket is not OPEN yet', async () => {
    jest.useFakeTimers();
    try {
      const { result } = setup();
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      expect(FakeWebSocket.instances).toHaveLength(1);
      // socket still CONNECTING: subscribed message must not trigger status requests
      act(() =>
        lastWs().simulateMessage({
          type: 'subscribed',
          id: 's1',
          participantId: 'me',
          participants: [{ id: 'other', pseudo: 'bob', isAnonymous: false }],
        })
      );
      expect(result.current.sessionId).toBe('s1');
      expect(lastWs().sent).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('participantJoined without a pseudo stores null', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() =>
      lastWs().simulateMessage({
        type: 'subscribed',
        id: 's1',
        participantId: 'me',
        participants: [],
      })
    );
    act(() => lastWs().simulateMessage({ type: 'participantJoined', participant: { id: 'p9' } }));
    expect(result.current.participants).toEqual([{ pseudo: null, isAnonymous: false, id: 'p9' }]);
  });

  it('connection timeout does not close a socket that is already OPEN', async () => {
    jest.useFakeTimers();
    try {
      setup();
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      expect(FakeWebSocket.instances).toHaveLength(1);
      // mark OPEN without firing onopen (so the timeout is not cleared)
      lastWs().readyState = FakeWebSocket.OPEN;
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(lastWs().closed).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});
