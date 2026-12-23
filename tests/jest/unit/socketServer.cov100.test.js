/**
 * Coverage-completion tests for srv/sockets/socketServer.js (target: 100%).
 *
 * Strategy: mock the 'ws' module with a controllable EventEmitter-based fake,
 * so the 'connection' handler can be driven synchronously with fake sockets.
 * This allows deterministic coverage of every branch: non-OPEN subscribers,
 * post-close messages, multi-session sockets, leader failover, error paths,
 * rate limiting, playlist management, etc.
 *
 * (The real-WS integration behaviour is covered by socketServer.test.js,
 * socketServer.leader-failover.test.js and backgroundMusicSocket.test.js.)
 */

jest.mock('../../../srv/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  access: jest.fn(),
  debug: jest.fn(),
}));

jest.mock('ws', () => {
  const { EventEmitter } = require('events');

  class FakeWS extends EventEmitter {
    constructor() {
      super();
      this.readyState = FakeWS.OPEN;
      this.send = jest.fn();
    }
  }
  FakeWS.CONNECTING = 0;
  FakeWS.OPEN = 1;
  FakeWS.CLOSING = 2;
  FakeWS.CLOSED = 3;

  class FakeServer extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      FakeServer.instances.push(this);
    }
    close(cb) {
      if (cb) cb();
    }
  }
  FakeServer.instances = [];

  FakeWS.Server = FakeServer;
  return FakeWS;
});

const WebSocket = require('ws');
const logger = require('../../../srv/utils/logger');
const {
  initializeWebSocketServer,
  wsServer,
  _resetStateForTests,
} = require('../../../srv/sockets/socketServer');

// ─── Helpers ──────────────────────────────────────────────────────────────────

function lastServer() {
  const instances = WebSocket.Server.instances;
  return instances[instances.length - 1];
}

function connect(server) {
  const ws = new WebSocket();
  server.emit('connection', ws);
  return ws;
}

function msg(ws, obj) {
  ws.emit('message', typeof obj === 'string' ? obj : JSON.stringify(obj));
}

function sent(ws) {
  return ws.send.mock.calls.map((c) => JSON.parse(c[0]));
}

function lastSent(ws) {
  const all = sent(ws);
  return all[all.length - 1];
}

function subscribeMsg(id, pseudo, participantId) {
  const m = { type: 'subscribe', id, pseudo };
  if (participantId) m.participantId = participantId;
  return m;
}

// ─── Suite ────────────────────────────────────────────────────────────────────

describe('socketServer cov100', () => {
  beforeEach(() => {
    _resetStateForTests();
    jest.clearAllMocks();
    WebSocket.Server.instances.length = 0;
  });

  describe('initializeWebSocketServer', () => {
    it('uses the explicit wsPort when provided', () => {
      const s = initializeWebSocketServer(null, 3000, 4567);
      expect(lastServer().options).toEqual({ port: 4567 });
      expect(s).toBe(lastServer());
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('port 4567'));
    });

    it('defaults to httpPort + 1 when wsPort is omitted', () => {
      initializeWebSocketServer(null, 4000);
      expect(lastServer().options).toEqual({ port: 4001 });
    });

    it('logs and rethrows when the WS server cannot start', () => {
      const RealServer = WebSocket.Server;
      WebSocket.Server = class extends RealServer {
        constructor() {
          throw new Error('listen EADDRINUSE');
        }
      };
      try {
        expect(() => initializeWebSocketServer(null, 3000, 4999)).toThrow('listen EADDRINUSE');
        expect(logger.error).toHaveBeenCalledWith(
          'Failed to start WebSocket server on port 4999:',
          'listen EADDRINUSE'
        );
      } finally {
        WebSocket.Server = RealServer;
      }
    });

    it('exposes the current server via the wsServer() getter', () => {
      const s = initializeWebSocketServer(null, 3000, 4568);
      expect(wsServer()).toBe(s);
    });
  });

  describe('subscribe', () => {
    it('assigns a random participantId when none is provided and acks with participants', () => {
      const s = initializeWebSocketServer(null, 3000, 4570);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'Alice'));
      const ack = lastSent(ws);
      expect(ack.type).toBe('subscribed');
      expect(ack.id).toBe('S');
      expect(typeof ack.participantId).toBe('string');
      expect(ack.participants).toHaveLength(1);
      expect(ack.participants[0]).toMatchObject({ pseudo: 'Alice', isAnonymous: false });
    });

    it('marks the participant anonymous when no pseudo is given', () => {
      const s = initializeWebSocketServer(null, 3000, 4571);
      const ws = connect(s);
      msg(ws, { type: 'subscribe', id: 'S' });
      const ack = lastSent(ws);
      expect(ack.participants[0].pseudo).toBeNull();
      expect(ack.participants[0].isAnonymous).toBe(true);
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('Anonymous'));
    });

    it('reuses a provided participantId and treats re-subscribe as a reconnect', () => {
      const s = initializeWebSocketServer(null, 3000, 4572);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'Alice', 'p1'));
      expect(lastSent(ws).participantId).toBe('p1');

      const sendsBefore = ws.send.mock.calls.length;
      msg(ws, subscribeMsg('S', 'Alice2', 'p1')); // reconnect with pseudo
      expect(lastSent(ws).type).toBe('subscribed');
      // no participantJoined broadcast on reconnect (only the ack was sent)
      expect(ws.send.mock.calls.length).toBe(sendsBefore + 1);
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('Client reconnected'));

      msg(ws, subscribeMsg('S', null, 'p1')); // reconnect without pseudo → 'Anonymous' arm
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('Anonymous'));
    });

    it('broadcasts participantJoined to other OPEN subscribers only', () => {
      const s = initializeWebSocketServer(null, 3000, 4573);
      const ws1 = connect(s);
      msg(ws1, subscribeMsg('S', 'Alice'));
      const ws2 = connect(s);
      msg(ws2, subscribeMsg('S', 'Bob'));
      const join = sent(ws1).find((m) => m.type === 'participantJoined');
      expect(join.participant.pseudo).toBe('Bob');

      // A non-OPEN existing subscriber must not receive the next participantJoined
      ws1.readyState = WebSocket.CLOSED;
      const ws3 = connect(s);
      msg(ws3, subscribeMsg('S', 'Carol'));
      expect(sent(ws1).filter((m) => m.type === 'participantJoined')).toHaveLength(1);
      expect(sent(ws2).filter((m) => m.type === 'participantJoined')).toHaveLength(1);
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('New client joined'));
    });
  });

  describe('broadcast', () => {
    it('errors when the client is not connected to any session', () => {
      const s = initializeWebSocketServer(null, 3000, 4574);
      const ws = connect(s);
      msg(ws, { type: 'message', content: { text: 'hi' } });
      expect(lastSent(ws)).toEqual({ type: 'error', message: 'Client not connected to any ID.' });
    });

    it('silently returns when the session subscriber set is gone (message after close)', () => {
      const s = initializeWebSocketServer(null, 3000, 4575);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'Alice'));
      ws.emit('close'); // solo close → session maps are deleted
      ws.send.mockClear();
      msg(ws, { type: 'message', content: {} }); // connectedId is still set in the closure
      expect(ws.send).not.toHaveBeenCalled(); // `if (!subs) return`
    });

    it('broadcasts to other OPEN subscribers, never to the sender or CLOSED sockets', () => {
      const s = initializeWebSocketServer(null, 3000, 4576);
      const ws1 = connect(s);
      const ws2 = connect(s);
      const ws3 = connect(s);
      msg(ws1, subscribeMsg('S', 'A'));
      msg(ws2, subscribeMsg('S', 'B'));
      msg(ws3, subscribeMsg('S', 'C'));
      ws3.readyState = WebSocket.CLOSED;
      ws1.send.mockClear();
      ws2.send.mockClear();
      ws3.send.mockClear();
      msg(ws1, { type: 'message', id: 'S', content: { text: 'hello' } });
      expect(lastSent(ws2)).toMatchObject({
        type: 'message',
        id: 'S',
        content: { text: 'hello' },
      });
      expect(ws1.send).not.toHaveBeenCalled();
      expect(ws3.send).not.toHaveBeenCalled();
    });

    it('rejects backgroundMusicChange from a non-leader', () => {
      const s = initializeWebSocketServer(null, 3000, 4577);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A'));
      msg(ws, { type: 'backgroundMusicChange', id: 'S', content: { filename: 'x.mp3' } });
      expect(lastSent(ws).message).toMatch(/Only the leader/);
    });

    it('rejects backgroundMusicStop and backgroundMusicVolumeChange from a non-leader', () => {
      const s = initializeWebSocketServer(null, 3000, 4613);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A'));
      msg(ws, { type: 'backgroundMusicStop', id: 'S' });
      expect(lastSent(ws).message).toMatch(/Only the leader/);
      msg(ws, { type: 'backgroundMusicVolumeChange', id: 'S', content: { volume: 1 } });
      expect(lastSent(ws).message).toMatch(/Only the leader/);
    });

    it('lets the leader broadcast every background-music / sound type to peers', () => {
      const s = initializeWebSocketServer(null, 3000, 4612);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws1, { type: 'setLeader', id: 'S' });
      ws2.send.mockClear();
      msg(ws1, { type: 'backgroundMusicChange', id: 'S', content: { filename: 'f.mp3' } });
      msg(ws1, { type: 'backgroundMusicStop', id: 'S' });
      msg(ws1, { type: 'backgroundMusicVolumeChange', id: 'S', content: { volume: 5 } });
      msg(ws1, { type: 'playSoundboardSound', id: 'S', content: { id: 1 } });
      msg(ws1, { type: 'ambianceStatusUpdate', id: 'S', content: { on: true } });
      const types = sent(ws2).map((m) => m.type);
      expect(types).toEqual(
        expect.arrayContaining([
          'backgroundMusicChange',
          'backgroundMusicStop',
          'backgroundMusicVolumeChange',
          'playSoundboardSound',
          'ambianceStatusUpdate',
        ])
      );
    });

    it('manages the playlist on backgroundMusicChange even when leader/participant are both undefined', () => {
      const s = initializeWebSocketServer(null, 3000, 4578);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'unsubscribe' }); // removes participantToWs[p1]; leader stays undefined
      ws.send.mockClear();

      // participantId === currentLeader === undefined → passes the leader check,
      // logs with 'unknown' participant and 'local' contentType (filename present)
      msg(ws, { type: 'backgroundMusicChange', id: 'S', content: { filename: 'a.mp3' } });
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('unknown'),
        expect.objectContaining({ sessionId: 'S', contentType: 'local' })
      );
      // duplicate track → `!playlist.includes(trackKey)` false arm
      msg(ws, { type: 'backgroundMusicChange', id: 'S', content: { filename: 'a.mp3' } });
      // no filename → trackKey falsy → skips playlist/index updates, contentType 'unknown'
      msg(ws, { type: 'backgroundMusicChange', id: 'S', content: {} });
      expect(logger.info).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({ contentType: 'unknown' })
      );

      msg(ws, { type: 'getPlaylist', id: 'S' });
      expect(lastSent(ws).content).toEqual({ playlist: ['a.mp3'], currentTrackIndex: 0 });
    });
  });

  describe('setLeader / getLeaderStatus', () => {
    it('setLeader errors when not connected, or when the participant is unknown', () => {
      const s = initializeWebSocketServer(null, 3000, 4590);
      const ws = connect(s);
      msg(ws, { type: 'setLeader' });
      expect(lastSent(ws).message).toBe('Client not connected to any ID.');

      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'unsubscribe' }); // removes the participantToWs entry
      ws.send.mockClear();
      msg(ws, { type: 'setLeader', id: 'S' });
      expect(lastSent(ws).message).toBe('Participant not found.');
    });

    it('getLeaderStatus errors when not connected, or when the participant is unknown', () => {
      const s = initializeWebSocketServer(null, 3000, 4591);
      const ws = connect(s);
      msg(ws, { type: 'getLeaderStatus' });
      expect(lastSent(ws).message).toBe('Client not connected to any ID.');

      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'unsubscribe' });
      ws.send.mockClear();
      msg(ws, { type: 'getLeaderStatus', id: 'S' });
      expect(lastSent(ws).message).toBe('Participant not found.');
    });

    it('setLeader broadcasts leaderChange to everyone and confirms leaderStatus; getLeaderStatus reports isLeader', () => {
      const s = initializeWebSocketServer(null, 3000, 4592);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      ws1.send.mockClear();
      ws2.send.mockClear();

      msg(ws1, { type: 'setLeader', id: 'S' });
      expect(lastSent(ws1)).toMatchObject({ type: 'leaderStatus', content: { isLeader: true } });
      const lc2 = sent(ws2).find((m) => m.type === 'leaderChange');
      expect(lc2.content.leaderId).toBe('p1');

      ws2.send.mockClear();
      msg(ws2, { type: 'getLeaderStatus', id: 'S' });
      expect(lastSent(ws2).content.isLeader).toBe(false);
      expect(lastSent(ws2).content.leaderId).toBe('p1');

      ws1.send.mockClear();
      msg(ws1, { type: 'getLeaderStatus', id: 'S' });
      expect(lastSent(ws1).content.isLeader).toBe(true);
    });

    it('setLeader skips non-OPEN subscribers for leaderChange but still sends leaderStatus', () => {
      const s = initializeWebSocketServer(null, 3000, 4593);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      ws2.readyState = WebSocket.CLOSED;
      ws1.send.mockClear();
      ws2.send.mockClear();
      msg(ws1, { type: 'setLeader', id: 'S' });
      expect(ws2.send).not.toHaveBeenCalled(); // leaderChange skipped (not OPEN)
      expect(lastSent(ws1).type).toBe('leaderStatus');
    });

    it('reaches the subs-less path of setLeader via a multi-session socket', () => {
      // ws subscribes S1 then S2; closing it deletes only the S2 maps, but its S1
      // participantToWs entry (p1) survives → participantId is found while
      // subscribers['S2'] is gone → the `if (subs)` false arm is taken.
      const s = initializeWebSocketServer(null, 3000, 4594);
      const ws = connect(s);
      msg(ws, subscribeMsg('S1', 'A', 'p1'));
      msg(ws, subscribeMsg('S2', 'A', 'p2'));
      ws.emit('close'); // deletes S2 maps + participantToWs[p2]; p1→ws remains
      ws.send.mockClear();
      msg(ws, { type: 'setLeader', id: 'S2' });
      expect(lastSent(ws)).toMatchObject({ type: 'leaderStatus', content: { isLeader: true } });
    });
  });

  describe('setPlaylist / getPlaylist', () => {
    it('errors when not connected to any session', () => {
      const s = initializeWebSocketServer(null, 3000, 4580);
      const ws = connect(s);
      msg(ws, { type: 'setPlaylist' });
      expect(lastSent(ws).message).toBe('Client not connected to any ID.');
      msg(ws, { type: 'getPlaylist' });
      expect(lastSent(ws).message).toBe('Client not connected to any ID.');
    });

    it('rejects setPlaylist from a non-leader', () => {
      const s = initializeWebSocketServer(null, 3000, 4581);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'setPlaylist', id: 'S', content: { playlist: ['a'] } });
      expect(lastSent(ws).message).toMatch(/Only the leader can set the playlist/);
    });

    it('leader can set a valid playlist with or without currentTrackIndex', () => {
      const s = initializeWebSocketServer(null, 3000, 4582);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'setLeader', id: 'S' });
      ws.send.mockClear();

      msg(ws, {
        type: 'setPlaylist',
        id: 'S',
        content: { playlist: ['a', 'b'], currentTrackIndex: 1 },
      });
      expect(lastSent(ws).content).toEqual({ playlist: ['a', 'b'], currentTrackIndex: 1 });

      msg(ws, { type: 'setPlaylist', id: 'S', content: { playlist: ['c'] } }); // no index → 0
      expect(lastSent(ws).content).toEqual({ playlist: ['c'], currentTrackIndex: 0 });
      expect(logger.debug).toHaveBeenCalledWith(
        expect.stringContaining('Playlist set for session S:'),
        ['c']
      );
    });

    it('rejects invalid playlist payloads (missing content / non-array playlist)', () => {
      const s = initializeWebSocketServer(null, 3000, 4583);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'setLeader', id: 'S' });
      ws.send.mockClear();

      msg(ws, { type: 'setPlaylist', id: 'S' }); // content undefined
      expect(lastSent(ws).message).toBe('Invalid playlist data.');
      msg(ws, { type: 'setPlaylist', id: 'S', content: { playlist: 'nope' } }); // not an array
      expect(lastSent(ws).message).toBe('Invalid playlist data.');
    });

    it('getPlaylist returns empty defaults when nothing was set', () => {
      const s = initializeWebSocketServer(null, 3000, 4584);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      ws.send.mockClear();
      msg(ws, { type: 'getPlaylist', id: 'S' });
      expect(lastSent(ws).content).toEqual({ playlist: [], currentTrackIndex: 0 });
    });
  });

  describe('trackEnded', () => {
    it('errors when not connected to any session', () => {
      const s = initializeWebSocketServer(null, 3000, 4585);
      const ws = connect(s);
      msg(ws, { type: 'trackEnded' });
      expect(lastSent(ws).message).toBe('Client not connected to any ID.');
      expect(logger.warn).toHaveBeenCalledWith('[Server] TrackEnded: No connectedId');
    });

    it('rejects trackEnded from a non-leader', () => {
      const s = initializeWebSocketServer(null, 3000, 4586);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'trackEnded', id: 'S' });
      expect(lastSent(ws).message).toMatch(/Only the leader can handle track ended/);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('is not leader'));
    });

    it('does nothing when the leader has an empty playlist', () => {
      const s = initializeWebSocketServer(null, 3000, 4587);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'setLeader', id: 'S' });
      ws.send.mockClear();
      msg(ws, { type: 'trackEnded', id: 'S' });
      expect(ws.send).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('No playlist'));
    });

    it('advances the playlist and broadcasts the next track to OPEN subscribers (with wrap-around)', () => {
      const s = initializeWebSocketServer(null, 3000, 4588);
      const ws1 = connect(s);
      const ws2 = connect(s);
      const ws3 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws3, subscribeMsg('S', 'C', 'p3'));
      msg(ws1, { type: 'setLeader', id: 'S' });
      msg(ws1, {
        type: 'setPlaylist',
        id: 'S',
        content: { playlist: ['t1', 't2'], currentTrackIndex: 0 },
      });
      ws3.readyState = WebSocket.CLOSED; // must be skipped
      ws1.send.mockClear();
      ws2.send.mockClear();
      ws3.send.mockClear();

      msg(ws1, { type: 'trackEnded', id: 'S' }); // 0 → 1 → t2
      for (const ws of [ws1, ws2]) {
        const b = sent(ws).find((m) => m.type === 'backgroundMusicChange');
        expect(b.content).toEqual({ trackKey: 't2', isAutoPlay: true });
      }
      expect(ws3.send).not.toHaveBeenCalled();

      msg(ws1, { type: 'trackEnded', id: 'S' }); // 1 → (1+1)%2 = 0 → wrap-around to t1
      const b = sent(ws1)
        .filter((m) => m.type === 'backgroundMusicChange')
        .pop();
      expect(b.content).toEqual({ trackKey: 't1', isAutoPlay: true });
    });
  });

  describe('requestStatus / statusResponse', () => {
    it('ignores requestStatus without session / content.type / target / when target is unknown or self', () => {
      const s = initializeWebSocketServer(null, 3000, 4595);
      const ws = connect(s);
      // no connectedId yet → first operand short-circuits
      msg(ws, { type: 'requestStatus', content: { type: 'x', targetParticipantId: 'p' } });
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      ws.send.mockClear();
      msg(ws, { type: 'requestStatus', id: 'S' }); // content?.type missing
      msg(ws, { type: 'requestStatus', id: 'S', content: { type: 'sync' } }); // no target
      msg(ws, {
        type: 'requestStatus',
        id: 'S',
        content: { type: 'sync', targetParticipantId: 'ghost' },
      });
      msg(ws, {
        type: 'requestStatus',
        id: 'S',
        content: { type: 'sync', targetParticipantId: 'p1' },
      }); // self
      expect(ws.send).not.toHaveBeenCalled();
    });

    it('routes requestStatus to the target participant, skipping non-OPEN targets', () => {
      const s = initializeWebSocketServer(null, 3000, 4596);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      ws2.send.mockClear();

      msg(ws1, {
        type: 'requestStatus',
        id: 'S',
        content: { type: 'sync', targetParticipantId: 'p2' },
      });
      expect(lastSent(ws2)).toMatchObject({
        type: 'statusRequest',
        id: 'S',
        content: { statusType: 'sync', requesterId: 'p1' },
      });

      ws2.readyState = WebSocket.CLOSED;
      ws2.send.mockClear();
      msg(ws1, {
        type: 'requestStatus',
        id: 'S',
        content: { type: 'sync', targetParticipantId: 'p2' },
      });
      expect(ws2.send).not.toHaveBeenCalled();
    });

    it('handles statusResponse guards and broadcasts to OPEN subscribers only', () => {
      const s = initializeWebSocketServer(null, 3000, 4597);
      const ws1 = connect(s);
      // no connectedId → early return
      msg(ws1, { type: 'statusResponse', content: { statusType: 'x' } });
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      ws1.send.mockClear();
      msg(ws1, { type: 'statusResponse', id: 'S' }); // no content → early return
      expect(ws1.send).not.toHaveBeenCalled();

      const ws2 = connect(s);
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      ws2.readyState = WebSocket.CLOSED;
      ws1.send.mockClear();
      ws2.send.mockClear();
      msg(ws1, {
        type: 'statusResponse',
        id: 'S',
        content: { statusType: 'x', statusData: 42, responderId: 'p1' },
      });
      expect(
        sent(ws1).some((m) => m.type === 'statusResponse' && m.content.statusData === 42)
      ).toBe(true);
      expect(ws2.send).not.toHaveBeenCalled(); // not OPEN

      // post-close: session maps deleted → `if (subs)` false arm
      ws2.emit('close');
      ws1.emit('close');
      ws1.send.mockClear();
      msg(ws1, { type: 'statusResponse', id: 'S', content: { statusType: 'x' } });
      expect(ws1.send).not.toHaveBeenCalled();
    });
  });

  describe('unsubscribe', () => {
    it('ignores unsubscribe without session or with an unknown participant', () => {
      const s = initializeWebSocketServer(null, 3000, 4598);
      const ws = connect(s);
      msg(ws, { type: 'unsubscribe' }); // no connectedId / participantId
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'unsubscribe' }); // valid → participantLeft (no remaining subs)
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('properly left'));
      ws.emit('close'); // session maps deleted
      msg(ws, { type: 'unsubscribe' }); // participants map gone → early return
    });

    it('broadcasts participantLeft to OPEN subscribers on unsubscribe', () => {
      const s = initializeWebSocketServer(null, 3000, 4599);
      const ws1 = connect(s);
      const ws2 = connect(s);
      const ws3 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws3, subscribeMsg('S', 'C', 'p3'));
      ws3.readyState = WebSocket.CLOSED;
      ws1.send.mockClear();
      ws2.send.mockClear();
      ws3.send.mockClear();

      msg(ws2, { type: 'unsubscribe' });
      expect(lastSent(ws1)).toEqual({ type: 'participantLeft', participantId: 'p2' });
      expect(ws3.send).not.toHaveBeenCalled(); // not OPEN
    });
  });

  describe('leader failover', () => {
    it('elects the oldest remaining participant when the leader unsubscribes', () => {
      const s = initializeWebSocketServer(null, 3000, 4600);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws1, { type: 'setLeader', id: 'S' });
      ws1.send.mockClear();
      ws2.send.mockClear();

      msg(ws1, { type: 'unsubscribe' });
      const lc = sent(ws2).find((m) => m.type === 'leaderChange');
      expect(lc.content.leaderId).toBe('p2');
      const ls = sent(ws2).find((m) => m.type === 'leaderStatus');
      expect(ls.content).toMatchObject({ isLeader: true, leaderId: 'p2' });
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Leader failover'));
    });

    it('still elects a new leader when its socket is not OPEN (skips the notifications)', () => {
      const s = initializeWebSocketServer(null, 3000, 4601);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws1, { type: 'setLeader', id: 'S' });
      ws2.readyState = WebSocket.CLOSED;
      ws2.send.mockClear();

      msg(ws1, { type: 'unsubscribe' });
      expect(ws2.send).not.toHaveBeenCalled(); // leaderChange + leaderStatus both skipped

      // the election did happen: ws2 reports itself as leader
      msg(ws2, { type: 'getLeaderStatus', id: 'S' });
      expect(lastSent(ws2).content).toMatchObject({ isLeader: true, leaderId: 'p2' });
    });

    it('deletes the leader when the last participant (the leader) disconnects', () => {
      const s = initializeWebSocketServer(null, 3000, 4602);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'setLeader', id: 'S' });
      ws.emit('close'); // solo leader → remaining empty → sessionLeaders.delete

      const ws2 = connect(s);
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      ws2.send.mockClear();
      msg(ws2, { type: 'getLeaderStatus', id: 'S' });
      expect(lastSent(ws2).content.isLeader).toBe(false);
      expect(lastSent(ws2).content.leaderId).toBeUndefined();
    });

    it('keeps the current leader when a non-leader disconnects', () => {
      const s = initializeWebSocketServer(null, 3000, 4614);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws1, { type: 'setLeader', id: 'S' });
      ws1.send.mockClear();

      ws2.emit('close');
      expect(lastSent(ws1).type).toBe('participantLeft');
      expect(sent(ws1).some((m) => m.type === 'leaderChange')).toBe(false);

      ws1.send.mockClear();
      msg(ws1, { type: 'getLeaderStatus', id: 'S' });
      expect(lastSent(ws1).content.isLeader).toBe(true);
    });
  });

  describe('updatePseudo', () => {
    it('ignores updatePseudo without session, participantId, or with an unknown participant', () => {
      const s = initializeWebSocketServer(null, 3000, 4603);
      const ws = connect(s);
      msg(ws, { type: 'updatePseudo', participantId: 'p1', pseudo: 'X' }); // no session
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      ws.send.mockClear();
      msg(ws, { type: 'updatePseudo', id: 'S' }); // no participantId
      msg(ws, { type: 'updatePseudo', id: 'S', participantId: 'ghost', pseudo: 'X' }); // unknown
      expect(ws.send).not.toHaveBeenCalled();
    });

    it('updates the pseudo and notifies OPEN subscribers (with and without pseudo)', () => {
      const s = initializeWebSocketServer(null, 3000, 4604);
      const ws1 = connect(s);
      const ws2 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      ws2.readyState = WebSocket.CLOSED;
      ws1.send.mockClear();
      ws2.send.mockClear();

      msg(ws1, { type: 'updatePseudo', id: 'S', participantId: 'p1', pseudo: 'Alice2' });
      expect(lastSent(ws1)).toEqual({
        type: 'updatePseudo',
        participantId: 'p1',
        pseudo: 'Alice2',
      });
      expect(ws2.send).not.toHaveBeenCalled(); // not OPEN

      msg(ws1, { type: 'updatePseudo', id: 'S', participantId: 'p1' }); // pseudo falsy → null
      expect(lastSent(ws1).pseudo).toBeNull();
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('Anonymous'));
    });
  });

  describe('close', () => {
    it('handles the close of a never-subscribed socket', () => {
      const s = initializeWebSocketServer(null, 3000, 4605);
      const ws = connect(s);
      expect(() => ws.emit('close')).not.toThrow();
      expect(logger.debug).toHaveBeenCalledWith('Connection closed');
    });

    it('notifies remaining OPEN participants and removes the session when it becomes empty', () => {
      const s = initializeWebSocketServer(null, 3000, 4606);
      const ws1 = connect(s);
      const ws2 = connect(s);
      const ws3 = connect(s);
      msg(ws1, subscribeMsg('S', 'A', 'p1'));
      msg(ws2, subscribeMsg('S', 'B', 'p2'));
      msg(ws3, subscribeMsg('S', 'C', 'p3'));
      ws3.readyState = WebSocket.CLOSED;
      ws1.send.mockClear();
      ws2.send.mockClear();
      ws3.send.mockClear();

      ws2.emit('close');
      expect(lastSent(ws1)).toEqual({ type: 'participantLeft', participantId: 'p2' });
      expect(ws3.send).not.toHaveBeenCalled(); // not OPEN
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('left session'));

      ws3.emit('close'); // removes the (closed) third socket from the subscriber set
      ws1.emit('close'); // last subscriber → whole session is cleaned up
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('No more subscribers'));
    });

    it('skips the participant cleanup when the session maps are already gone (post-reset close)', () => {
      const s = initializeWebSocketServer(null, 3000, 4607);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      _resetStateForTests(); // wipes the maps while the closure still holds S/p1
      ws.emit('close'); // subscribers.get('S') is undefined → outer cleanup only
      expect(logger.debug).toHaveBeenCalledWith('Connection closed');
    });
  });

  describe('message handler edge cases', () => {
    it('catches malformed JSON without crashing', () => {
      const s = initializeWebSocketServer(null, 3000, 4608);
      const ws = connect(s);
      msg(ws, 'not json{{{');
      expect(logger.error).toHaveBeenCalledWith('Error processing message:', expect.anything());
    });

    it('ignores ping and warns on unknown message types', () => {
      const s = initializeWebSocketServer(null, 3000, 4609);
      const ws = connect(s);
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      msg(ws, { type: 'ping' });
      msg(ws, { type: 'somethingUnknown' });
      expect(logger.warn).toHaveBeenCalledWith('Unknown message type:', 'somethingUnknown');
    });

    it('rate limits a client after 10 messages within one second', () => {
      const s = initializeWebSocketServer(null, 3000, 4610);
      const ws = connect(s);
      // the subscribe message is rate-limited on the socket key; post-subscribe
      // messages use the `session:participant` bucket → 10 allowed, 11th limited
      msg(ws, subscribeMsg('S', 'A', 'p1'));
      for (let i = 0; i < 11; i++) msg(ws, { type: 'ping', id: 'S' });
      expect(sent(ws).some((m) => m.type === 'error' && /Rate limit/.test(m.message))).toBe(true);
    });

    it('rate-limit window expires: timestamps older than 1s are filtered out', () => {
      const s = initializeWebSocketServer(null, 3000, 4611);
      const ws = connect(s);
      let now = 1_000_000;
      const spy = jest.spyOn(Date, 'now').mockImplementation(() => now);
      try {
        for (let i = 0; i < 10; i++) msg(ws, { type: 'ping' }); // 10 allowed at t0
        now += 2000; // jump 2s → old timestamps leave the window
        for (let i = 0; i < 10; i++) msg(ws, { type: 'ping' }); // all allowed again
        expect(sent(ws).filter((m) => m.type === 'error')).toHaveLength(0);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
