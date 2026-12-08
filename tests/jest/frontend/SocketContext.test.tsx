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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
    expect(result.current.connected).toBe(false);
    act(() => lastWs().simulateOpen());
    expect(result.current.connected).toBe(true);
    expect(result.current.statusMessage).toContain('Connected');
  });

  it('subscribe() sends a subscribe message when the socket is open', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    act(() => result.current.subscribe('session-42'));
    const msg = JSON.parse(lastWs().sent[0]);
    expect(msg.type).toBe('subscribe');
    expect(msg.id).toBe('session-42');
    expect(localStorage.getItem('lastJoinId')).toBe('session-42');
  });

  it('subscribe() while connecting queues the id and sends it on open', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
    act(() => result.current.subscribe('queued-session'));
    expect(lastWs().sent).toHaveLength(0);
    act(() => lastWs().simulateOpen());
    const msg = JSON.parse(lastWs().sent[0]);
    expect(msg).toMatchObject({ type: 'subscribe', id: 'queued-session' });
  });

  it('joins from lastJoinId in localStorage on open', async () => {
    localStorage.setItem('lastJoinId', 'stored-session');
    setup();
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    expect(JSON.parse(lastWs().sent[0])).toMatchObject({ type: 'subscribe', id: 'stored-session' });
  });

  it('handles "subscribed": sets session/participant, participants, cleans URL param', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
    act(() => lastWs().simulateOpen());
    const handler = jest.fn();
    result.current.addMessageHandler(handler);
    act(() => lastWs().simulateRawMessage('not-json{{{'));
    expect(handler).not.toHaveBeenCalled();
    expect(result.current.connected).toBe(true);
  });

  it('send() only transmits when the socket is OPEN', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
    act(() => result.current.send({ type: 'message', id: 'x' }));
    expect(lastWs().sent).toHaveLength(0); // still CONNECTING
    act(() => lastWs().simulateOpen());
    act(() => result.current.send({ type: 'message', id: 'x' }));
    expect(lastWs().sent).toHaveLength(1);
  });

  it('disconnect() sends unsubscribe and clears session state', async () => {
    const { result } = setup();
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
    await waitFor(() => expect(FakeWebSocket.instances.length).toBe(1), { timeout: 3000 });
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
      expect(FakeWebSocket.instances.length).toBe(1);
      act(() => lastWs().simulateOpen());
      expect(result.current.connected).toBe(true);
      act(() => lastWs().close());
      expect(result.current.connected).toBe(false);
      expect(result.current.statusMessage).toContain('Reconnecting');
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(FakeWebSocket.instances.length).toBe(2); // reconnected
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
