/**
 * computeWsUrl unit tests — every branch of the WebSocket endpoint computation
 * (localhost vs deployed, http/https, explicit port vs default, env overrides).
 */

import { computeWsUrl } from '../../../src/contexts/SocketContext';

describe('computeWsUrl', () => {
  const loc = (hostname: string, port = '', protocol = 'http:') => ({ hostname, port, protocol });

  it('localhost defaults to ws on port 3001', () => {
    expect(computeWsUrl(loc('localhost', '5173'), {}).url).toBe('ws://localhost:3001');
    expect(computeWsUrl(loc('127.0.0.1', '5173'), {}).url).toBe('ws://127.0.0.1:3001');
  });

  it('localhost env overrides win (VITE_WS_PORT/HOST/PATH)', () => {
    const r = computeWsUrl(loc('localhost', '5173'), {
      VITE_WS_PORT: '9999',
      VITE_WS_HOST: 'ws.example.com',
      VITE_WS_PATH: '/socket',
    });
    expect(r.url).toBe('ws://ws.example.com:9999/socket');
    expect(r).toMatchObject({ port: 9999, host: 'ws.example.com', path: '/socket' });
  });

  it('non-localhost https with explicit port: httpPort + 1, wss', () => {
    expect(computeWsUrl(loc('example.com', '8443', 'https:'), {}).url).toBe(
      'wss://example.com:8444'
    );
  });

  it('non-localhost http without port: defaults to 80 -> 81', () => {
    expect(computeWsUrl(loc('example.com'), {}).url).toBe('ws://example.com:81');
  });

  it('non-localhost https without port: defaults to 443 -> 444', () => {
    expect(computeWsUrl(loc('example.com', '', 'https:'), {}).url).toBe('wss://example.com:444');
  });

  it('non-localhost: VITE_WS_PORT overrides the computed port', () => {
    expect(computeWsUrl(loc('example.com', '8443', 'https:'), { VITE_WS_PORT: '7777' }).url).toBe(
      'wss://example.com:7777'
    );
  });

  it('non-localhost: VITE_WS_HOST and VITE_WS_PATH override host and path', () => {
    expect(
      computeWsUrl(loc('example.com', '', 'https:'), {
        VITE_WS_HOST: 'sock.example.com',
        VITE_WS_PATH: '/ws',
      }).url
    ).toBe('wss://sock.example.com:444/ws');
  });
});
