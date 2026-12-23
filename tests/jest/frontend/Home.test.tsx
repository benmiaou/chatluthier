/**
 * Home page tests — responsive layout switch (mobile tabs vs desktop grid),
 * panel composition, and props forwarded to audio/session children.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type React from 'react';
import { MantineProvider } from '@mantine/core';
import { Home } from '../../../src/pages/Home';
import { useAuthContext } from '../../../src/contexts/AuthContext';

jest.mock('../../../src/contexts/AuthContext', () => ({
  useAuthContext: jest.fn(),
}));

jest.mock('../../../src/components/audio/AmbianceSounds', () => ({
  AmbianceSounds: ({ userId }: { userId?: string | null }) => (
    <div data-testid="panel-ambiance" data-user={userId ?? ''} />
  ),
}));
jest.mock('../../../src/components/audio/Soundboard', () => ({
  Soundboard: ({ userId }: { userId?: string | null }) => (
    <div data-testid="panel-soundboard" data-user={userId ?? ''} />
  ),
}));
jest.mock('../../../src/components/audio/BackgroundMusic', () => ({
  BackgroundMusic: ({ variant }: { variant?: string }) => (
    <div data-testid="panel-bgmusic" data-variant={variant ?? 'full'} />
  ),
}));

// The provider owns userId/isAdmin forwarding and the shared playback state;
// mock it as a pass-through that exposes the forwarded props for assertions.
jest.mock('../../../src/contexts/BackgroundMusicContext', () => ({
  BackgroundMusicProvider: ({
    children,
    userId,
  }: {
    children: React.ReactNode;
    userId?: string | null;
  }) => (
    <div data-testid="bgmusic-provider" data-user={userId ?? ''}>
      {children}
    </div>
  ),
  useBackgroundMusicContext: () => null,
}));
jest.mock('../../../src/components/session/SessionManager', () => ({
  SessionManager: () => <div data-testid="panel-session" />,
}));

const mockUseAuthContext = useAuthContext as jest.Mock;

function setViewport(mobile: boolean) {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 48em)' ? mobile : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function renderHome() {
  return render(
    <MantineProvider>
      <Home />
    </MantineProvider>
  );
}

describe('Home page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAuthContext.mockReturnValue({ userId: 'user-42', isAdmin: true });
  });

  describe('desktop layout', () => {
    beforeEach(() => setViewport(false));

    it('renders all three panels side by side plus background music, without tabs', () => {
      renderHome();
      expect(screen.getByTestId('panel-soundboard')).toBeTruthy();
      expect(screen.getByTestId('panel-ambiance')).toBeTruthy();
      expect(screen.getByTestId('panel-session')).toBeTruthy();
      expect(screen.getByTestId('panel-bgmusic')).toBeTruthy();
      expect(screen.queryByRole('tab')).toBeNull();
    });

    it('forwards userId to audio panels and to the background music provider', () => {
      renderHome();
      expect(screen.getByTestId('panel-soundboard').getAttribute('data-user')).toBe('user-42');
      expect(screen.getByTestId('panel-ambiance').getAttribute('data-user')).toBe('user-42');
      expect(screen.getByTestId('bgmusic-provider').getAttribute('data-user')).toBe('user-42');
    });
  });

  describe('mobile layout', () => {
    beforeEach(() => setViewport(true));

    it('renders three tabs and shows the ambiance panel by default', () => {
      renderHome();
      expect(screen.getByRole('tab', { name: 'Soundboard' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Ambiance' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Session' })).toBeTruthy();
      // No dedicated Background tab: the 3-line bar above the tabs hosts the controls
      expect(screen.queryByRole('tab', { name: 'Background Music' })).toBeNull();
      expect(screen.getByTestId('panel-ambiance')).toBeVisible();
      expect(screen.getByTestId('panel-soundboard')).not.toBeVisible();
      expect(screen.getAllByTestId('panel-bgmusic')).toHaveLength(1);
    });

    it('switches panels when a tab is clicked', () => {
      renderHome();
      fireEvent.click(screen.getByRole('tab', { name: 'Soundboard' }));
      expect(screen.getByTestId('panel-soundboard')).toBeVisible();
      expect(screen.getByTestId('panel-ambiance')).not.toBeVisible();

      fireEvent.click(screen.getByRole('tab', { name: 'Session' }));
      expect(screen.getByTestId('panel-session')).toBeVisible();
      expect(screen.getByTestId('panel-soundboard')).not.toBeVisible();
    });

    it('keeps inactive panels mounted across tab switches (audio must not stop)', () => {
      renderHome();
      // Both panels mounted from the start
      expect(screen.getByTestId('panel-soundboard')).toBeInTheDocument();
      expect(screen.getByTestId('panel-ambiance')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('tab', { name: 'Soundboard' }));
      // The previously active panel stays mounted, only hidden — unmounting it
      // would kill playing sounds and reset their state (keepMountedMode
      // "display-none", not the default React Activity mode).
      expect(screen.getByTestId('panel-ambiance')).toBeInTheDocument();
      expect(screen.getByTestId('panel-ambiance')).not.toBeVisible();
      expect(screen.getByTestId('panel-soundboard')).toBeVisible();

      fireEvent.click(screen.getByRole('tab', { name: 'Ambiance' }));
      expect(screen.getByTestId('panel-soundboard')).toBeInTheDocument();
      expect(screen.getByTestId('panel-ambiance')).toBeVisible();
    });
  });

  describe('anonymous user', () => {
    beforeEach(() => setViewport(false));

    it('forwards an empty userId when logged out', () => {
      mockUseAuthContext.mockReturnValue({ userId: null, isAdmin: false });
      renderHome();
      expect(screen.getByTestId('panel-soundboard').getAttribute('data-user')).toBe('');
      expect(screen.getByTestId('bgmusic-provider').getAttribute('data-user')).toBe('');
    });
  });
});
