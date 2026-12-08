/**
 * Security regression test for AuthContext:
 *
 * Bug fixed: when /check-session and /refresh-token both failed, the app fell
 * back to a `persistentUser` object in localStorage — including `isAdmin` — so
 * any user could flip admin-only UI by editing localStorage. Auth state must
 * come from the server only; the legacy key is now removed on failure.
 */

import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { AuthProvider, useAuthContext } from '../../../src/contexts/AuthContext';

function AuthStateProbe({ onState }: { onState: (s: unknown) => void }) {
  const auth = useAuthContext();
  React.useEffect(() => {
    onState({
      isSignedIn: auth.isSignedIn,
      userId: auth.userId,
      isAdmin: auth.isAdmin,
    });
  });
  return null;
}

describe('AuthContext - no client-side auth fallback (regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    // Both session endpoints fail (e.g. expired cookies, no network)
    (global.fetch as jest.Mock).mockRejectedValue(new Error('network down'));
  });

  it('does NOT sign in from a forged persistentUser in localStorage', async () => {
    localStorage.setItem(
      'persistentUser',
      JSON.stringify({ userId: 'admin-forged', userName: 'Evil', isAdmin: true })
    );

    let lastState: { isSignedIn: boolean; userId: string | null; isAdmin: boolean } | null = null;
    render(
      <AuthProvider>
        <AuthStateProbe onState={(s) => (lastState = s as typeof lastState)} />
      </AuthProvider>
    );

    // The session check runs after a 1s delay; wait for it to settle
    await waitFor(
      () => {
        expect(lastState).not.toBeNull();
      },
      { timeout: 4000 }
    );
    await new Promise((r) => setTimeout(r, 1500));

    expect(lastState!.isSignedIn).toBe(false);
    expect(lastState!.isAdmin).toBe(false);
    expect(lastState!.userId).toBeNull();
    // Legacy key cleaned up
    expect(localStorage.getItem('persistentUser')).toBeNull();
  });
});
