/**
 * AuthContext tests — real AuthProvider via renderHook, global.fetch mocked per endpoint.
 *
 * Endpoints under test (src/contexts/AuthContext.tsx):
 *   GET  /check-session           -> { isSignedIn, userId?, email?, pseudo?, userPicture?, isAdmin? }
 *   POST /refresh-token
 *   POST /login                   -> { userId, pseudo, isAdmin, userPicture? }
 *   POST /register                -> { pseudo, userId, userPicture? }
 *   POST /request-password-reset
 *   POST /get-secret-question     -> { secretQuestion }
 *
 * Session check runs after a 1000ms delay -> fake timers + advanceTimersByTimeAsync.
 */

import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { AuthProvider, useAuthContext } from '../../../src/contexts/AuthContext';
import { handleError } from '../../../src/utils/logger';

jest.mock('../../../src/utils/logger', () => ({
  handleError: jest.fn(),
}));

const mockHandleError = handleError as jest.Mock;
const mockFetch = globalThis.fetch as jest.Mock;

// ─── fetch response helpers ───────────────────────────────────────────────────

function okJson(data: unknown) {
  const text = JSON.stringify(data);
  return Promise.resolve({
    ok: true,
    status: 200,
    text: async () => text,
    json: async () => JSON.parse(text),
  });
}

function errRes(status: number, body: string) {
  return Promise.resolve({
    ok: false,
    status,
    text: async () => body,
    json: async () => JSON.parse(body),
  });
}

/** Route mock: map path -> responder (called with (path, options)) */
function routeFetch(routes: Record<string, (path: string, options?: RequestInit) => unknown>) {
  mockFetch.mockImplementation((url: string, options?: RequestInit) => {
    const path = String(url);
    const responder = routes[path];
    if (!responder) {
      return Promise.reject(new Error(`unexpected fetch ${path}`));
    }
    return responder(path, options);
  });
}

function callsTo(path: string) {
  return mockFetch.mock.calls.filter((c) => c[0] === path);
}

// ─── setup helpers ────────────────────────────────────────────────────────────

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

async function advanceSessionCheck() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
}

function setup() {
  return renderHook(() => useAuthContext(), { wrapper });
}

/** Run fn inside act, capturing a rejection so act's callback stays resolved. */
async function catchAct(fn: () => Promise<unknown>): Promise<unknown> {
  let caught: unknown;
  await act(async () => {
    try {
      await fn();
    } catch (err) {
      caught = err;
    }
  });
  return caught;
}

describe('AuthContext', () => {
  let pseudoEvents: CustomEvent[];
  let listener: (e: Event) => void;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    localStorage.clear();
    mockFetch.mockReset();
    pseudoEvents = [];
    listener = (e: Event) => pseudoEvents.push(e as CustomEvent);
    window.addEventListener('pseudoUpdated', listener);
  });

  afterEach(() => {
    window.removeEventListener('pseudoUpdated', listener);
    jest.useRealTimers();
  });

  // ─── initial state / provider contract ──────────────────────────────────────

  it('throws when useAuthContext is used outside AuthProvider', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useAuthContext())).toThrow(
      'useAuthContext must be used within AuthProvider'
    );
    spy.mockRestore();
  });

  it('starts signed out with null fields before the session check fires', () => {
    routeFetch({ '/check-session': () => okJson({ isSignedIn: false }) });
    const { result } = setup();
    expect(result.current).toMatchObject({
      isSignedIn: false,
      userId: null,
      userName: null,
      userPicture: null,
      isAdmin: false,
      token: null,
    });
    expect(mockFetch).not.toHaveBeenCalled(); // 1s delay not elapsed yet
  });

  // ─── session restore (/check-session) ───────────────────────────────────────

  it('restores the session from /check-session (email preferred as userName, admin flag)', async () => {
    routeFetch({
      '/check-session': () =>
        okJson({
          isSignedIn: true,
          userId: 'u1',
          email: 'a@b.c',
          pseudo: 'ignored-pseudo',
          userPicture: 'pic.png',
          isAdmin: true,
        }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(callsTo('/check-session')).toHaveLength(1);
    expect(callsTo('/check-session')[0][1]).toMatchObject({ credentials: 'include' });
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: 'u1',
      userName: 'a@b.c',
      userPicture: 'pic.png',
      isAdmin: true,
      token: null,
    });
  });

  it('falls back to pseudo when no email, and defaults userPicture/isAdmin', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: true, userId: 'u2', pseudo: 'bob' }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: 'u2',
      userName: 'bob',
      userPicture: null,
      isAdmin: false,
    });
  });

  it('userName is null when neither email nor pseudo is returned', async () => {
    routeFetch({ '/check-session': () => okJson({ isSignedIn: true, userId: 'u3' }) });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current.userName).toBeNull();
  });

  it('check-session with only isSignedIn:true defaults every other field', async () => {
    routeFetch({ '/check-session': () => okJson({ isSignedIn: true }) });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: null,
      userName: null,
      userPicture: null,
      isAdmin: false,
    });
  });

  it('stays signed out when /check-session answers isSignedIn:false', async () => {
    routeFetch({ '/check-session': () => okJson({ isSignedIn: false }) });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current.isSignedIn).toBe(false);
    expect(result.current.userId).toBeNull();
  });

  it('refreshes the token then retries /check-session when the first check fails', async () => {
    let checks = 0;
    routeFetch({
      '/check-session': () => {
        checks += 1;
        return checks === 1
          ? errRes(401, 'expired')
          : okJson({ isSignedIn: true, userId: 'u9', pseudo: 'retry', isAdmin: true });
      },
      '/refresh-token': () => okJson({}),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(callsTo('/check-session')).toHaveLength(2);
    expect(callsTo('/refresh-token')).toHaveLength(1);
    expect(callsTo('/refresh-token')[0][1]).toMatchObject({ method: 'POST' });
    expect(result.current).toMatchObject({ isSignedIn: true, userName: 'retry', isAdmin: true });
  });

  it('retry after refresh maps email/userPicture and defaults missing userId/isAdmin', async () => {
    let checks = 0;
    routeFetch({
      '/check-session': () => {
        checks += 1;
        return checks === 1
          ? errRes(401, 'expired')
          : okJson({ isSignedIn: true, email: 'r@x.io', userPicture: 'rp.png' });
      },
      '/refresh-token': () => okJson({}),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: null,
      userName: 'r@x.io',
      userPicture: 'rp.png',
      isAdmin: false,
    });
  });

  it('stays signed out when the retry /check-session after refresh says isSignedIn:false', async () => {
    let checks = 0;
    routeFetch({
      '/check-session': () => {
        checks += 1;
        return checks === 1 ? errRes(401, 'expired') : okJson({ isSignedIn: false });
      },
      '/refresh-token': () => okJson({}),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(callsTo('/check-session')).toHaveLength(2);
    expect(result.current.isSignedIn).toBe(false);
  });

  it('retry after refresh with only isSignedIn:true defaults userName/userPicture/isAdmin', async () => {
    let checks = 0;
    routeFetch({
      '/check-session': () => {
        checks += 1;
        return checks === 1 ? errRes(401, 'expired') : okJson({ isSignedIn: true });
      },
      '/refresh-token': () => okJson({}),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: null,
      userName: null,
      userPicture: null,
      isAdmin: false,
    });
  });

  it('cleans the legacy persistentUser key and stays signed out when refresh also fails', async () => {
    localStorage.setItem('persistentUser', JSON.stringify({ userId: 'forged', isAdmin: true }));
    routeFetch({
      '/check-session': () => errRes(401, 'no'),
      '/refresh-token': () => errRes(401, 'no'),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(result.current.isSignedIn).toBe(false);
    expect(result.current.isAdmin).toBe(false);
    expect(localStorage.getItem('persistentUser')).toBeNull();
  });

  it('reports to handleError when the session bootstrap itself blows up', async () => {
    // Make the legacy-key cleanup throw so the OUTER catch runs handleError
    const removeSpy = jest.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('storage denied');
    });
    routeFetch({
      '/check-session': () => errRes(401, 'no'),
      '/refresh-token': () => errRes(401, 'no'),
    });
    const { result } = setup();
    await advanceSessionCheck();
    expect(mockHandleError).toHaveBeenCalledWith(expect.any(Error), 'AuthContext.checkSession');
    expect(result.current.isSignedIn).toBe(false);
    removeSpy.mockRestore();
  });

  // ─── login ──────────────────────────────────────────────────────────────────

  it('loginWithPseudo signs in, stores pseudo, removes legacy key and dispatches pseudoUpdated', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/login': () =>
        okJson({ userId: 'u1', pseudo: 'Alice', isAdmin: true, userPicture: 'a.png' }),
    });
    localStorage.setItem('persistentUser', 'legacy');
    const { result } = setup();
    await advanceSessionCheck();

    await act(async () => {
      await result.current.loginWithPseudo('Alice', 'secret', true);
    });

    const [path, options] = callsTo('/login')[0] as [string, RequestInit];
    expect(path).toBe('/login');
    expect(options.method).toBe('POST');
    expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(options.body as string)).toEqual({
      pseudo: 'Alice',
      password: 'secret',
      rememberMe: true,
    });
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: 'u1',
      userName: 'Alice',
      userPicture: 'a.png',
      isAdmin: true,
    });
    expect(localStorage.getItem('userPseudo')).toBe('Alice');
    expect(localStorage.getItem('persistentUser')).toBeNull();
    expect(pseudoEvents).toHaveLength(1);
    expect(pseudoEvents[0].detail).toEqual({ pseudo: 'Alice' });
  });

  it('loginWithPseudo defaults rememberMe to false and tolerates missing picture/isAdmin', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/login': () => okJson({ userId: 'u2', pseudo: 'Bob' }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.loginWithPseudo('Bob', 'pw');
    });
    const [, options] = callsTo('/login')[0] as [string, RequestInit];
    expect(JSON.parse(options.body as string)).toEqual({
      pseudo: 'Bob',
      password: 'pw',
      rememberMe: false,
    });
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userName: 'Bob',
      userPicture: null,
      isAdmin: false,
    });
  });

  it('loginWithPseudo propagates ApiError and leaves state signed out', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/login': () => errRes(401, 'bad credentials'),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err1 = await catchAct(() => result.current.loginWithPseudo('x', 'y'));
    expect(err1).toBeInstanceOf(Error);
    expect((err1 as Error).message).toBe('API /login failed (401): bad credentials');
    expect(result.current.isSignedIn).toBe(false);
    expect(localStorage.getItem('userPseudo')).toBeNull();
    expect(pseudoEvents).toHaveLength(0);
  });

  // ─── register ───────────────────────────────────────────────────────────────

  it('registerWithPseudo signs in as non-admin and dispatches pseudoUpdated', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/register': () => okJson({ pseudo: 'New', userId: 'u3', userPicture: 'n.png' }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.registerWithPseudo('New', 'pw123', 'Pet?', 'Cat');
    });
    const [, options] = callsTo('/register')[0] as [string, RequestInit];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body as string)).toEqual({
      pseudo: 'New',
      password: 'pw123',
      secretQuestion: 'Pet?',
      email: '',
      secretAnswer: 'Cat',
    });
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userId: 'u3',
      userName: 'New',
      userPicture: 'n.png',
      isAdmin: false,
    });
    expect(localStorage.getItem('userPseudo')).toBe('New');
    expect(pseudoEvents[0].detail).toEqual({ pseudo: 'New' });
  });

  it('registerWithPseudo defaults userPicture to null when absent', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/register': () => okJson({ pseudo: 'NoPic', userId: 'u4' }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.registerWithPseudo('NoPic', 'pw123', 'q', 'a');
    });
    expect(result.current).toMatchObject({
      isSignedIn: true,
      userName: 'NoPic',
      userPicture: null,
    });
  });

  it('registerWithPseudo surfaces the backend error message from an ApiError JSON body', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/register': () => errRes(409, JSON.stringify({ error: 'Pseudo already taken' })),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err2 = await catchAct(() => result.current.registerWithPseudo('dup', 'pw', 'q', 'a'));
    expect(err2).toBeInstanceOf(Error);
    expect((err2 as Error).message).toBe('Pseudo already taken');
    expect(result.current.isSignedIn).toBe(false);
  });

  it('registerWithPseudo falls back to the raw ApiError body when not JSON', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/register': () => errRes(500, 'raw server failure'),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err3 = await catchAct(() => result.current.registerWithPseudo('x', 'pw', 'q', 'a'));
    expect(err3).toBeInstanceOf(Error);
    expect((err3 as Error).message).toBe('raw server failure');
  });

  it('registerWithPseudo uses the generic message when the ApiError body is empty', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/register': () => errRes(500, ''),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err4 = await catchAct(() => result.current.registerWithPseudo('x', 'pw', 'q', 'a'));
    expect(err4).toBeInstanceOf(Error);
    expect((err4 as Error).message).toBe('Registration failed');
  });

  it('registerWithPseudo rethrows non-ApiError failures unchanged', async () => {
    const networkError = new TypeError('fetch failed');
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/register': () => Promise.reject(networkError),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err5 = await catchAct(() => result.current.registerWithPseudo('x', 'pw', 'q', 'a'));
    expect(err5).toBeInstanceOf(Error);
    expect(err5).toBe(networkError);
  });

  // ─── password reset / secret question ───────────────────────────────────────

  it('getSecretQuestion returns the question from the server', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/get-secret-question': () => okJson({ secretQuestion: "First pet's name?" }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    let value: { secretQuestion: string } | undefined;
    await act(async () => {
      value = await result.current.getSecretQuestion('alice');
    });
    const [, options] = callsTo('/get-secret-question')[0] as [string, RequestInit];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body as string)).toEqual({ pseudo: 'alice' });
    expect(value).toEqual({ secretQuestion: "First pet's name?" });
  });

  it('getSecretQuestion wraps ApiError with backend message, raw-body-less fallback, and rethrows others', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/get-secret-question': () => errRes(404, JSON.stringify({ error: 'Unknown pseudo' })),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err6 = await catchAct(() => result.current.getSecretQuestion('ghost'));
    expect(err6).toBeInstanceOf(Error);
    expect((err6 as Error).message).toBe('Unknown pseudo');

    mockFetch.mockImplementation((url: string) =>
      String(url) === '/get-secret-question'
        ? errRes(500, 'not-json-body')
        : okJson({ isSignedIn: false })
    );
    const err7 = await catchAct(() => result.current.getSecretQuestion('ghost'));
    expect(err7).toBeInstanceOf(Error);
    expect((err7 as Error).message).toBe('Failed to retrieve secret question');

    const networkError = new TypeError('offline');
    mockFetch.mockImplementation((url: string) =>
      String(url) === '/get-secret-question'
        ? Promise.reject(networkError)
        : okJson({ isSignedIn: false })
    );
    const err8 = await catchAct(() => result.current.getSecretQuestion('ghost'));
    expect(err8).toBeInstanceOf(Error);
    expect(err8).toBe(networkError);
  });

  it('requestPasswordReset posts pseudo/answer/newPassword and resolves on success', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/request-password-reset': () => okJson(null),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.requestPasswordReset('alice', 'Cat', 'newpw1');
    });
    const [, options] = callsTo('/request-password-reset')[0] as [string, RequestInit];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body as string)).toEqual({
      pseudo: 'alice',
      secretAnswer: 'Cat',
      newPassword: 'newpw1',
    });
  });

  it('requestPasswordReset wraps ApiError (backend message / fallback) and rethrows others', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/request-password-reset': () => errRes(400, JSON.stringify({ error: 'Wrong answer' })),
    });
    const { result } = setup();
    await advanceSessionCheck();
    const err9 = await catchAct(() => result.current.requestPasswordReset('a', 'b', 'c'));
    expect(err9).toBeInstanceOf(Error);
    expect((err9 as Error).message).toBe('Wrong answer');

    mockFetch.mockImplementation((url: string) =>
      String(url) === '/request-password-reset'
        ? errRes(400, 'plain text body')
        : okJson({ isSignedIn: false })
    );
    const err10 = await catchAct(() => result.current.requestPasswordReset('a', 'b', 'c'));
    expect(err10).toBeInstanceOf(Error);
    expect((err10 as Error).message).toBe('Password reset failed');

    const networkError = new TypeError('offline');
    mockFetch.mockImplementation((url: string) =>
      String(url) === '/request-password-reset'
        ? Promise.reject(networkError)
        : okJson({ isSignedIn: false })
    );
    const err11 = await catchAct(() => result.current.requestPasswordReset('a', 'b', 'c'));
    expect(err11).toBeInstanceOf(Error);
    expect(err11).toBe(networkError);
  });

  // ─── signOut ────────────────────────────────────────────────────────────────

  it('signOut clears state, removes userPseudo and dispatches pseudoUpdated(null)', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/login': () => okJson({ userId: 'u1', pseudo: 'Alice', isAdmin: false }),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.loginWithPseudo('Alice', 'pw');
    });
    expect(result.current.isSignedIn).toBe(true);
    expect(pseudoEvents).toHaveLength(1);

    await act(async () => {
      await result.current.signOut();
    });
    expect(result.current).toMatchObject({
      isSignedIn: false,
      userId: null,
      userName: null,
      userPicture: null,
      isAdmin: false,
      token: null,
    });
    expect(localStorage.getItem('userPseudo')).toBeNull();
    expect(pseudoEvents).toHaveLength(2);
    expect(pseudoEvents[1].detail).toEqual({ pseudo: null });
  });

  // ─── token refresh interval ─────────────────────────────────────────────────

  it('refreshes the token every 55 minutes while signed in and stays signed in on success', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/login': () => okJson({ userId: 'u1', pseudo: 'Alice', isAdmin: false }),
      '/refresh-token': () => okJson({}),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.loginWithPseudo('Alice', 'pw');
    });
    expect(callsTo('/refresh-token')).toHaveLength(0);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(55 * 60 * 1000);
    });
    expect(callsTo('/refresh-token')).toHaveLength(1);
    expect(callsTo('/refresh-token')[0][1]).toMatchObject({ method: 'POST' });
    expect(result.current.isSignedIn).toBe(true);
  });

  it('signs out and reports when the periodic token refresh fails', async () => {
    routeFetch({
      '/check-session': () => okJson({ isSignedIn: false }),
      '/login': () => okJson({ userId: 'u1', pseudo: 'Alice', isAdmin: false }),
      '/refresh-token': () => okJson({}),
    });
    const { result } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await result.current.loginWithPseudo('Alice', 'pw');
    });
    // Now make refresh fail
    mockFetch.mockImplementation((url: string) =>
      String(url) === '/refresh-token' ? errRes(401, 'expired') : okJson({ isSignedIn: false })
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(55 * 60 * 1000);
    });
    expect(mockHandleError).toHaveBeenCalledWith(expect.any(Error), 'AuthContext.tokenRefresh');
    expect(result.current.isSignedIn).toBe(false);
    expect(localStorage.getItem('userPseudo')).toBeNull();
    expect(pseudoEvents[pseudoEvents.length - 1].detail).toEqual({ pseudo: null });
  });

  it('does not schedule the refresh interval while signed out, and clears timers on unmount', async () => {
    routeFetch({ '/check-session': () => okJson({ isSignedIn: false }) });
    const { result, unmount } = setup();
    await advanceSessionCheck();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    });
    expect(callsTo('/refresh-token')).toHaveLength(0);
    expect(result.current.isSignedIn).toBe(false);
    unmount(); // runs the effect cleanups (clearTimeout / clearInterval)
  });
});
