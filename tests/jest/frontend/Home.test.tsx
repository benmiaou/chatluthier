/**
 * Home page tests — responsive layout switch (mobile tabs vs desktop grid),
 * panel composition, and props forwarded to audio/session children.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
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
  BackgroundMusic: ({ userId, isAdmin }: { userId?: string | null; isAdmin?: boolean }) => (
    <div
      data-testid="panel-bgmusic"
      data-user={userId ?? ''}
      data-admin={String(Boolean(isAdmin))}
    />
  ),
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

    it('forwards userId to audio panels and userId/isAdmin to background music', () => {
      renderHome();
      expect(screen.getByTestId('panel-soundboard').getAttribute('data-user')).toBe('user-42');
      expect(screen.getByTestId('panel-ambiance').getAttribute('data-user')).toBe('user-42');
      expect(screen.getByTestId('panel-bgmusic').getAttribute('data-user')).toBe('user-42');
      expect(screen.getByTestId('panel-bgmusic').getAttribute('data-admin')).toBe('true');
    });
  });

  describe('mobile layout', () => {
    beforeEach(() => setViewport(true));

    it('renders four tabs and shows the ambiance panel by default', () => {
      renderHome();
      expect(screen.getByRole('tab', { name: 'Soundboard' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Ambiance' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Session' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Background Music' })).toBeTruthy();
      expect(screen.getByTestId('panel-ambiance')).toBeVisible();
      expect(screen.getByTestId('panel-soundboard')).not.toBeVisible();
      // Two instances on mobile: compact bar at the bottom + full panel in the Background tab
      expect(screen.getAllByTestId('panel-bgmusic')).toHaveLength(2);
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
  });

  describe('anonymous user', () => {
    beforeEach(() => setViewport(false));

    it('forwards an empty userId when logged out', () => {
      mockUseAuthContext.mockReturnValue({ userId: null, isAdmin: false });
      renderHome();
      expect(screen.getByTestId('panel-soundboard').getAttribute('data-user')).toBe('');
      expect(screen.getByTestId('panel-bgmusic').getAttribute('data-admin')).toBe('false');
    });
  });
});
