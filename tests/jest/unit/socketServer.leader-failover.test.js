/**
 * Regression tests for socketServer leader failover + pre-subscribe rate limiting.
 *
 * Bugs fixed:
 * - When the session leader disconnected (or unsubscribed), NO new leader was
 *   elected → background music stopped for everyone while the session lived.
 * - The rate limiter was keyed on `connectedId` (null before subscribe), so all
 *   pre-subscribe clients shared a single "null" bucket.
 */

const http = require('node:http');
const WebSocket = require('ws');
const { initializeWebSocketServer } = require('../../../srv/sockets/socketServer');

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const wsPort = port + 100;
      const wsServer = initializeWebSocketServer(server, port, wsPort);
      resolve({ server, wsServer, port: wsPort });
    });
  });
}

function openClient(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const messages = [];
    ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

function sendAndWait(senderWs, payload, receiverMessages, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const before = receiverMessages.length;
    senderWs.send(JSON.stringify(payload));
    const deadline = Date.now() + timeout;
    const poll = setInterval(() => {
      if (receiverMessages.length > before) {
        clearInterval(poll);
        resolve(receiverMessages[receiverMessages.length - 1]);
      } else if (Date.now() > deadline) {
        clearInterval(poll);
        reject(new Error('Timed out waiting for message'));
      }
    }, 10);
  });
}

function waitFor(condition, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeout;
    const poll = setInterval(() => {
      if (condition()) {
        clearInterval(poll);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(poll);
        reject(new Error('Condition timed out'));
      }
    }, 10);
  });
}

async function subscribe(ws, messages, sessionId, pseudo, participantId = null) {
  const payload = { type: 'subscribe', id: sessionId, pseudo };
  if (participantId) payload.participantId = participantId;
  return sendAndWait(ws, payload, messages);
}

describe('socketServer - leader failover (regression)', () => {
  jest.setTimeout(15000);
  let server, wsServer, port;
  const openClients = [];

  function trackedOpenClient(p) {
    return openClient(p).then((client) => {
      openClients.push(client.ws);
      return client;
    });
  }

  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    ({ server, wsServer, port } = await startServer());
  });

  beforeEach(() => {
    const { _resetStateForTests } = require('../../../srv/sockets/socketServer');
    _resetStateForTests();
  });

  afterEach(() => {
    for (const ws of openClients.splice(0)) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    }
  });

  afterAll((done) => {
    jest.restoreAllMocks();
    wsServer.close(() => server.close(done));
  });

  it('elects the oldest remaining participant as leader when the leader disconnects', async () => {
    const a = await trackedOpenClient(port);
    const b = await trackedOpenClient(port);

    const ackA = await subscribe(a.ws, a.messages, 'session-failover-1', 'Alice');
    await subscribe(b.ws, b.messages, 'session-failover-1', 'Bob');
    const ackB = b.messages.find((m) => m.type === 'subscribed');

    // A becomes leader
    await sendAndWait(a.ws, { type: 'setLeader', id: 'session-failover-1' }, a.messages);
    const statusA = a.messages.find((m) => m.type === 'leaderStatus');
    expect(statusA.content.isLeader).toBe(true);

    // A (the leader) disconnects abruptly
    const beforeB = b.messages.length;
    a.ws.close();

    // B must receive a leaderChange pointing at itself
    await waitFor(() => b.messages.slice(beforeB).some((m) => m.type === 'leaderChange'));
    const leaderChange = b.messages.slice(beforeB).find((m) => m.type === 'leaderChange');
    expect(leaderChange.content.leaderId).toBe(ackB.participantId);

    // B must also receive a leaderStatus confirming it is now the leader
    await waitFor(() => b.messages.slice(beforeB).some((m) => m.type === 'leaderStatus'));
    const leaderStatus = b.messages.slice(beforeB).find((m) => m.type === 'leaderStatus');
    expect(leaderStatus.content.isLeader).toBe(true);
    expect(ackA.participantId).not.toBe(ackB.participantId);
  });

  it('elects a new leader on explicit unsubscribe of the leader', async () => {
    const a = await trackedOpenClient(port);
    const b = await trackedOpenClient(port);

    await subscribe(a.ws, a.messages, 'session-failover-2', 'Alice');
    const ackB = await subscribe(b.ws, b.messages, 'session-failover-2', 'Bob');

    // A becomes leader
    await sendAndWait(a.ws, { type: 'setLeader', id: 'session-failover-2' }, a.messages);

    // A (the leader) explicitly unsubscribes — handleUnsubscribe uses the sender's participantId
    const beforeB = b.messages.length;
    a.ws.send(JSON.stringify({ type: 'unsubscribe' }));

    await waitFor(() => b.messages.slice(beforeB).some((m) => m.type === 'leaderChange'));
    const leaderChange = b.messages.slice(beforeB).find((m) => m.type === 'leaderChange');
    expect(leaderChange.content.leaderId).toBe(ackB.participantId);
  });

  it('keeps the old leader when a non-leader disconnects', async () => {
    const a = await trackedOpenClient(port);
    const b = await trackedOpenClient(port);

    await subscribe(a.ws, a.messages, 'session-failover-3', 'Alice');
    await subscribe(b.ws, b.messages, 'session-failover-3', 'Bob');

    await sendAndWait(a.ws, { type: 'setLeader', id: 'session-failover-3' }, a.messages);

    const beforeA = a.messages.length;
    b.ws.close();

    // A receives participantLeft but must NOT receive any leaderChange
    await waitFor(() => a.messages.slice(beforeA).some((m) => m.type === 'participantLeft'));
    await new Promise((r) => setTimeout(r, 300));
    const leaderChanges = a.messages.slice(beforeA).filter((m) => m.type === 'leaderChange');
    expect(leaderChanges).toHaveLength(0);
  });

  it('rate limits pre-subscribe clients per socket (not on a shared null key)', async () => {
    const a = await trackedOpenClient(port);
    const b = await trackedOpenClient(port);

    // Neither client subscribes — 12 rapid pings from A
    for (let i = 0; i < 12; i++) {
      a.ws.send(JSON.stringify({ type: 'ping' }));
    }
    await waitFor(() => a.messages.some((m) => m.type === 'error'), 3000);
    expect(a.messages.find((m) => m.type === 'error').message).toMatch(/rate limit/i);

    // B must still have its own bucket: its pings are not rate limited
    for (let i = 0; i < 5; i++) {
      b.ws.send(JSON.stringify({ type: 'ping' }));
    }
    await new Promise((r) => setTimeout(r, 300));
    expect(b.messages.filter((m) => m.type === 'error')).toHaveLength(0);
  });
});
