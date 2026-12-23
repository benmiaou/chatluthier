import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import React from 'react';
import { handleError } from '../utils/logger';
import { apiFetch, ApiError } from '../services/api';
import { EP } from '../services/endpoints';
import { ignoreRejection } from '../utils/ignoreRejection';

interface AuthState {
  isSignedIn: boolean;
  userId: string | null;
  userName: string | null;
  userPicture: string | null;
  isAdmin: boolean;
  token: string | null;
}

interface AuthContextValue extends AuthState {
  isSignedIn: boolean;
  userName: string | null;
  userPicture: string | null; // Add this line
  signOut: () => void;
  loginWithPseudo: (pseudo: string, password: string, rememberMe?: boolean) => Promise<void>;
  registerWithPseudo: (
    pseudo: string,
    password: string,
    secretQuestion: string,
    secretAnswer: string,
    email?: string
  ) => Promise<void>;
  getSecretQuestion: (pseudo: string) => Promise<{ secretQuestion: string }>;
  requestPasswordReset: (
    pseudo: string,
    secretAnswer: string,
    newPassword: string
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: Readonly<{ children: ReactNode }>): React.ReactElement {
  const [auth, setAuth] = useState<AuthState>({
    isSignedIn: false,
    userId: null,
    userName: null,
    userPicture: null,
    isAdmin: false,
    token: null,
  });

  const signOut = useCallback(() => {
    // Clear pseudo from localStorage
    localStorage.removeItem('userPseudo');
    setAuth({
      isSignedIn: false,
      userId: null,
      userName: null,
      userPicture: null,
      isAdmin: false,
      token: null,
    });

    // Notify WebSocket to clear pseudo for current session if connected.
    // SocketContext also re-applies the current pseudo on every (re)subscribe,
    // so no artificial delay is needed here.
    window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: { pseudo: null } }));
  }, []);

  // Check for existing session on initial load
  useEffect(() => {
    const checkSession = async () => {
      try {
        // First, try to check the session with the current access token
        try {
          const data = await apiFetch<{
            isSignedIn: boolean;
            userId?: string;
            email?: string;
            pseudo?: string;
            userPicture?: string;
            isAdmin?: boolean;
            error?: string;
          }>(EP.checkSession);

          if (data.isSignedIn) {
            setAuth({
              isSignedIn: true,
              userId: data.userId ?? null,
              userName: data.email || data.pseudo || null,
              userPicture: data.userPicture || null,
              isAdmin: data.isAdmin || false,
              token: null,
            });
          }
        } catch {
          // Session check error is intentionally swallowed here: an expired or
          // invalid token is the expected case, so we fall back to refresh below.
          // If session check fails, try to refresh the token
          try {
            await apiFetch(EP.refreshToken, { method: 'POST' });

            // After successful refresh, try session check again
            const retryData = await apiFetch<{
              isSignedIn: boolean;
              userId?: string;
              email?: string;
              pseudo?: string;
              userPicture?: string;
              isAdmin?: boolean;
            }>(EP.checkSession);

            if (retryData.isSignedIn) {
              setAuth({
                isSignedIn: true,
                userId: retryData.userId ?? null,
                userName: retryData.email || retryData.pseudo || null,
                userPicture: retryData.userPicture || null,
                isAdmin: retryData.isAdmin || false,
                token: null,
              });
            }
          } catch {
            // Refresh error is intentionally swallowed: it means the session is
            // no longer valid, so we clean up and sign out instead of throwing.
            // No localStorage fallback: auth state must come from the server
            // (a client-stored isAdmin/userId would be spoofable). Clean up any
            // legacy "persistentUser" key left by older versions.
            localStorage.removeItem('persistentUser');
          }
        }
      } catch (err: unknown) {
        handleError(err, 'AuthContext.checkSession');
      }
    };

    // Add a small delay to ensure page is fully loaded before checking session
    const sessionTimeout = setTimeout(() => {
      checkSession().catch(ignoreRejection);
    }, 1000); // 500ms delay

    return () => {
      clearTimeout(sessionTimeout);
    };
  }, []);

  // Set up token refresh mechanism
  useEffect(() => {
    if (!auth.isSignedIn) {
      return;
    }

    // Refresh token every 55 minutes to maintain session (before 1-hour access token expires)
    const refreshInterval = setInterval(
      async () => {
        try {
          // apiFetch throws ApiError on non-2xx — treat any failure as "sign out"
          await apiFetch(EP.refreshToken, { method: 'POST' });
        } catch (err: unknown) {
          handleError(err, 'AuthContext.tokenRefresh');
          signOut();
        }
      },
      55 * 60 * 1000
    ); // 55 minutes

    return () => {
      clearInterval(refreshInterval);
    };
  }, [auth.isSignedIn, signOut]);

  const loginWithPseudo = useCallback(
    async (pseudo: string, _password: string, rememberMe = false) => {
      const data = await apiFetch<{
        userId: string;
        pseudo: string;
        isAdmin: boolean;
        userPicture?: string;
      }>(EP.login, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pseudo, password: _password, rememberMe }),
      });

      // Store pseudo in localStorage for WebSocket session tracking
      localStorage.setItem('userPseudo', data.pseudo);
      // Legacy cleanup: never store auth data (isAdmin/userId) client-side
      localStorage.removeItem('persistentUser');

      setAuth({
        isSignedIn: true,
        userId: data.userId,
        userName: data.pseudo,
        userPicture: data.userPicture || null,
        isAdmin: data.isAdmin ?? false,
        token: null,
      });

      // Notify WebSocket to update pseudo for current session if connected
      window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: { pseudo: data.pseudo } }));
    },
    []
  );

  const registerWithPseudo = useCallback(
    async (
      pseudo: string,
      password: string,
      secretQuestion: string,
      secretAnswer: string,
      email = ''
    ) => {
      let data: { pseudo: string; userId: string; userPicture?: string };
      try {
        data = await apiFetch(EP.register, {
          method: 'POST',
          // "email" is a honeypot field: always empty for real users, filled by bots
          body: JSON.stringify({ pseudo, password, secretQuestion, secretAnswer, email }),
        });
      } catch (err: unknown) {
        // Surface the backend error message (ApiError body is the raw response)
        if (err instanceof ApiError) {
          const errorData = err.json() as { error?: string } | null;
          throw new Error(errorData?.error || err.body || 'Registration failed');
        }
        throw err;
      }
      // Store pseudo in localStorage for WebSocket session tracking
      localStorage.setItem('userPseudo', data.pseudo);

      setAuth({
        isSignedIn: true,
        userId: data.userId,
        userName: data.pseudo,
        userPicture: data.userPicture || null,
        isAdmin: false, // New users are not admins
        token: null,
      });

      // Notify WebSocket to update pseudo for current session if connected
      window.dispatchEvent(new CustomEvent('pseudoUpdated', { detail: { pseudo: data.pseudo } }));
    },
    []
  );

  const requestPasswordReset = useCallback(
    async (pseudo: string, secretAnswer: string, newPassword: string) => {
      try {
        return await apiFetch<void>(EP.requestPasswordReset, {
          method: 'POST',
          body: JSON.stringify({ pseudo, secretAnswer, newPassword }),
        });
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          const errorData = err.json() as { error?: string } | null;
          throw new Error(errorData?.error || 'Password reset failed');
        }
        throw err;
      }
    },
    []
  );

  const getSecretQuestion = useCallback(async (pseudo: string) => {
    try {
      return await apiFetch<{ secretQuestion: string }>(EP.getSecretQuestion, {
        method: 'POST',
        body: JSON.stringify({ pseudo }),
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        const errorData = err.json() as { error?: string } | null;
        throw new Error(errorData?.error || 'Failed to retrieve secret question');
      }
      throw err;
    }
  }, []);

  const contextValue = useMemo(
    () => ({
      ...auth,
      signOut,
      loginWithPseudo,
      registerWithPseudo,
      requestPasswordReset,
      getSecretQuestion,
    }),
    [auth, signOut, loginWithPseudo, registerWithPseudo, requestPasswordReset, getSecretQuestion]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuthContext must be used within AuthProvider');
  }
  return ctx;
}
