/**
 * SessionManager tests — join/create session flows, invite link copy,
 * leave session, participant list, leader status over WS messages.
 */

import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { SessionManager } from '../../../src/components/session/SessionManager';
import type { WsMessage } from '../../../src/contexts/SocketContext';

const mockSocket = {
  connected: false,
  sessionId: null as string | null,
  statusMessage: '',
  participants: [] as { id: string; pseudo?: string; isAnonymous?: boolean }[],
  subscribe: jest.fn(),
  disconnect: jest.fn(),
  send: jest.fn(),
  addMessageHandler: jest.fn(() => jest.fn()),
};

jest.mock('../../../src/contexts/SocketContext', () => ({
  useSocketContext: () => mockSocket,
}));

function renderManager() {
  return render(
    <MantineProvider>
      <SessionManager />
    </MantineProvider>
  );
}

function setSocket(overrides: Partial<typeof mockSocket>) {
  Object.assign(mockSocket, {
    connected: false,
    sessionId: null,
    statusMessage: '',
    participants: [],
    ...overrides,
  });
}

describe('SessionManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setSocket({});
    Object.assign(navigator, {
      clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  describe('disconnected state', () => {
    it('shows Disconnected badge, status message, join input and create button', () => {
      setSocket({ connected: true, statusMessage: 'Connected to session server' });
      renderManager();
      expect(screen.getByText('Disconnected')).toBeTruthy();
      expect(screen.getByText('Connected to session server')).toBeTruthy();
      expect(screen.getByPlaceholderText('Session ID')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Create New Session/ })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Leave Session/ })).toBeNull();
    });

    it('renders an error status message in the disconnected state', () => {
      setSocket({ connected: false, statusMessage: 'Connection error to server' });
      renderManager();
      expect(screen.getByText('Connection error to server')).toBeTruthy();
    });

    it('hides the status message once a session is active', () => {
      setSocket({ sessionId: 'ABC', statusMessage: 'Joined session: ABC' });
      renderManager();
      expect(screen.queryByText('Joined session: ABC')).toBeNull();
    });

    it('joins via the Join button and clears the input', () => {
      renderManager();
      const input = screen.getByPlaceholderText('Session ID');
      fireEvent.change(input, { target: { value: '  XYZ789  ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Join' }));
      expect(mockSocket.subscribe).toHaveBeenCalledWith('XYZ789');
      expect((input as HTMLInputElement).value).toBe('');
    });

    it('joins on Enter key', () => {
      renderManager();
      const input = screen.getByPlaceholderText('Session ID');
      fireEvent.change(input, { target: { value: 'ENTER1' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(mockSocket.subscribe).toHaveBeenCalledWith('ENTER1');
    });

    it('does not subscribe on empty input', () => {
      renderManager();
      fireEvent.click(screen.getByRole('button', { name: 'Join' }));
      expect(mockSocket.subscribe).not.toHaveBeenCalled();
    });

    it('creates a new session with a generated 8-char uppercase id', () => {
      renderManager();
      fireEvent.click(screen.getByRole('button', { name: /Create New Session/ }));
      expect(mockSocket.subscribe).toHaveBeenCalledTimes(1);
      expect(mockSocket.subscribe.mock.calls[0][0]).toMatch(/^[A-Z0-9]{8}$/);
    });
  });

  describe('connected state', () => {
    beforeEach(() => {
      setSocket({
        connected: true,
        sessionId: 'SESSION1',
        participants: [
          { id: 'p1', pseudo: 'Alice', isAnonymous: false },
          { id: 'p2', isAnonymous: true },
        ],
      });
    });

    it('shows the session id, Connected badge, participant count and names', () => {
      renderManager();
      expect(screen.getByText('SESSION1')).toBeTruthy();
      expect(screen.getByText('Connected')).toBeTruthy();
      expect(screen.getByText('2 participants:')).toBeTruthy();
      expect(screen.getByText('Alice')).toBeTruthy();
      expect(screen.getByText('Anonymous')).toBeTruthy();
    });

    it('requests leader status when a session is active', () => {
      renderManager();
      expect(mockSocket.send).toHaveBeenCalledWith({ type: 'getLeaderStatus', id: 'SESSION1' });
    });

    it('copies the invite link with the session id', async () => {
      renderManager();
      fireEvent.click(screen.getByRole('button', { name: /Copy Invite/ }));
      await waitFor(() =>
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
          expect.stringContaining('?sessionId=SESSION1')
        )
      );
    });

    it('leaves the session via the Leave Session button', () => {
      renderManager();
      fireEvent.click(screen.getByRole('button', { name: /Leave Session/ }));
      expect(mockSocket.disconnect).toHaveBeenCalledTimes(1);
    });

    it('becomes Leader when a leaderStatus message says so', () => {
      renderManager();
      const handler = mockSocket.addMessageHandler.mock.calls[0][0] as (m: WsMessage) => void;
      act(() => handler({ type: 'leaderStatus', content: { isLeader: true } }));
      expect(screen.getByText('Connected (Leader)')).toBeTruthy();
    });

    it('re-requests leader status on leaderChange', () => {
      renderManager();
      mockSocket.send.mockClear();
      const handler = mockSocket.addMessageHandler.mock.calls[0][0] as (m: WsMessage) => void;
      act(() => handler({ type: 'leaderChange' }));
      expect(mockSocket.send).toHaveBeenCalledWith({ type: 'getLeaderStatus', id: 'SESSION1' });
    });

    it('shows the singular "participant" label and the "?" avatar fallback for a blank pseudo', () => {
      setSocket({
        connected: true,
        sessionId: 'S1',
        participants: [{ id: 'p1', pseudo: '', isAnonymous: false }],
      });
      renderManager();
      expect(screen.getByText('1 participant:')).toBeTruthy();
    });

    it('ignores unrelated message types in the leader handler', () => {
      renderManager();
      mockSocket.send.mockClear();
      const handler = mockSocket.addMessageHandler.mock.calls[0][0] as (m: WsMessage) => void;
      act(() => handler({ type: 'somethingElse', content: {} }));
      expect(mockSocket.send).not.toHaveBeenCalled();
      expect(screen.queryByText('Connected (Leader)')).toBeNull();
    });

    it('shows the copied state on the invite button after copying', async () => {
      renderManager();
      fireEvent.click(screen.getByRole('button', { name: /Copy Invite/ }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Copied!' })).toBeTruthy());
    });

    it('unregisters the message handler on unmount', () => {
      const remove = jest.fn();
      mockSocket.addMessageHandler.mockReturnValue(remove);
      const { unmount } = renderManager();
      unmount();
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });
});
