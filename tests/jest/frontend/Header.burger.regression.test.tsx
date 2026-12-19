/**
 * Regression test — burger menu must survive a full mobile flow:
 * open menu -> open a modal from a menu item -> close the modal -> re-open menu.
 *
 * Covers the double-toggle bug where the Burger carried its own onClick while
 * Menu.Target composed it with Mantine's own toggle (menu opened then closed
 * immediately on re-click). The menu is now controlled via onChange only.
 *
 * The viewport/rect patch simulates a real mobile layout: without it jsdom
 * reports zero-size rects and floating-ui's hide() middleware sets
 * display:none on the dropdown, making role queries flaky.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import React from 'react';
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
  RequestSoundModal: () => null,
}));

jest.mock('../../../src/components/modals/SoundLibraryModal', () => ({
  SoundLibraryModal: ({
    opened,
    onClose,
    mode,
  }: {
    opened: boolean;
    onClose: () => void;
    mode: string;
  }) =>
    opened ? (
      <div>
        <span>library-modal-open-{mode}</span>
        <button onClick={onClose}>close-library</button>
      </div>
    ) : null,
}));
jest.mock('../../../src/components/modals/AddSoundModal', () => ({
  AddSoundModal: () => null,
}));
jest.mock('../../../src/components/modals/ReviewRequestsModal', () => ({
  ReviewRequestsModal: () => null,
}));

beforeAll(() => {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: 390,
  });
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: 844,
  });
  Element.prototype.getBoundingClientRect = function () {
    return {
      width: 100,
      height: 40,
      top: 10,
      left: 10,
      right: 110,
      bottom: 50,
      x: 10,
      y: 10,
      toJSON: () => ({}),
    } as DOMRect;
  };
});

function renderHeader() {
  return render(
    <MantineProvider>
      <AppHeader />
    </MantineProvider>
  );
}

const sleep = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

describe('AppHeader burger menu regression', () => {
  beforeEach(() => {
    mockAuth = { userId: 'u1', isAdmin: false };
    mockNavigate.mockClear();
  });

  it('menu stays open on re-click after using a menu action and closing its modal', async () => {
    renderHeader();
    const burger = screen.getByLabelText('Open actions menu');

    // open the menu
    fireEvent.click(burger);
    await screen.findByRole('menu');

    // use an action: opens the modal, menu closes
    const menuItems = screen.getAllByText('Edit My Sounds');
    fireEvent.click(menuItems[menuItems.length - 1]);
    await screen.findByText('library-modal-open-user');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    // close the modal
    fireEvent.click(screen.getByText('close-library'));
    await waitFor(() => expect(screen.queryByText('library-modal-open-user')).toBeNull());

    // re-click the burger: menu must open and STAY open (no self-closing flicker)
    fireEvent.click(burger);
    await screen.findByRole('menu');
    await sleep(400);
    expect(screen.queryByRole('menu')).not.toBeNull();
    expect(burger.getAttribute('aria-expanded')).toBe('true');

    // toggling closed still works
    fireEvent.click(burger);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(burger.getAttribute('aria-expanded')).toBe('false');

    // and re-opens cleanly again
    fireEvent.click(burger);
    await screen.findByRole('menu');
    await sleep(400);
    expect(screen.queryByRole('menu')).not.toBeNull();
  });

  it('clicking outside closes the menu', async () => {
    renderHeader();
    const burger = screen.getByLabelText('Open actions menu');

    fireEvent.click(burger);
    await screen.findByRole('menu');

    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(burger.getAttribute('aria-expanded')).toBe('false');
  });
});
