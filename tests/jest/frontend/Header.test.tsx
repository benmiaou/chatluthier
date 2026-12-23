/**
 * Header tests — action buttons on desktop, burger menu on mobile,
 * admin-only actions, modals wired to the right actions.
 */

import { render, screen, fireEvent, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { AppHeader } from '../../../src/components/layout/Header';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));

let mockAuth: { userId: string | null; isAdmin: boolean } = { userId: 'u1', isAdmin: false };
jest.mock('../../../src/contexts/AuthContext', () => ({
  useAuthContext: () => mockAuth,
}));

jest.mock('../../../src/components/auth/AuthButtons', () => ({
  AuthButtons: () => <div>auth-buttons</div>,
}));

jest.mock('../../../src/components/modals/RequestSoundModal', () => ({
  RequestSoundModal: ({ opened }: { opened: boolean }) =>
    opened ? <div>request-modal-open</div> : null,
}));
jest.mock('../../../src/components/modals/SoundLibraryModal', () => ({
  SoundLibraryModal: ({ opened, mode }: { opened: boolean; mode: string }) =>
    opened ? <div>library-modal-open-{mode}</div> : null,
}));
jest.mock('../../../src/components/modals/AddSoundModal', () => ({
  AddSoundModal: () => null,
}));
jest.mock('../../../src/components/modals/ReviewRequestsModal', () => ({
  ReviewRequestsModal: ({ opened }: { opened: boolean }) =>
    opened ? <div>review-modal-open</div> : null,
}));

function renderHeader() {
  return render(
    <MantineProvider>
      <AppHeader />
    </MantineProvider>
  );
}

describe('AppHeader', () => {
  beforeEach(() => {
    mockAuth = { userId: 'u1', isAdmin: false };
    mockNavigate.mockClear();
  });

  it('shows user actions (Request Sound, Edit My Sounds) for a logged-in user', () => {
    renderHeader();
    expect(screen.getByRole('button', { name: 'Request Sound' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit My Sounds' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit Server Sounds' })).toBeNull();
  });

  it('shows admin actions only for admins', () => {
    mockAuth = { userId: 'admin1', isAdmin: true };
    renderHeader();
    expect(screen.getByRole('button', { name: 'Edit Server Sounds' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Review Requests' })).toBeTruthy();
  });

  it('hides all actions and the burger when logged out', () => {
    mockAuth = { userId: null, isAdmin: false };
    renderHeader();
    expect(screen.queryByRole('button', { name: 'Request Sound' })).toBeNull();
    expect(screen.queryByLabelText('Open actions menu')).toBeNull();
  });

  async function openBurgerMenu() {
    fireEvent.click(screen.getByLabelText('Open actions menu'));
    const menu = await screen.findByRole('menu');
    return within(menu);
  }

  it('renders a burger menu that opens the same actions and wires the user modal', async () => {
    renderHeader();
    const menu = await openBurgerMenu();
    // menu items duplicate the desktop buttons
    expect(screen.getAllByText('Edit My Sounds').length).toBeGreaterThanOrEqual(2);
    fireEvent.click(menu.getByText('Edit My Sounds'));
    expect(await screen.findByText('library-modal-open-user')).toBeTruthy();
  });

  it('burger menu wires the request modal', async () => {
    renderHeader();
    const menu = await openBurgerMenu();
    fireEvent.click(menu.getByText('Request Sound'));
    expect(await screen.findByText('request-modal-open')).toBeTruthy();
  });

  it('admin burger menu wires server edit + review modals', async () => {
    mockAuth = { userId: 'admin1', isAdmin: true };
    renderHeader();
    const menu = await openBurgerMenu();
    fireEvent.click(menu.getByText('Edit Server Sounds'));
    expect(await screen.findByText('library-modal-open-admin')).toBeTruthy();
  });

  it('admin burger menu wires the review requests modal and closes the menu', async () => {
    mockAuth = { userId: 'admin1', isAdmin: true };
    renderHeader();
    const menu = await openBurgerMenu();
    fireEvent.click(menu.getByText('Review Requests'));
    expect(await screen.findByText('review-modal-open')).toBeTruthy();
    // menu closed after the action
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('desktop review button opens the review modal', async () => {
    mockAuth = { userId: 'admin1', isAdmin: true };
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Review Requests' }));
    expect(await screen.findByText('review-modal-open')).toBeTruthy();
  });

  it('clicking the logo navigates to /', () => {
    renderHeader();
    fireEvent.click(screen.getByAltText('Le Chat Luthier'));
    expect(mockNavigate).toHaveBeenCalledWith('/');
  });
});
