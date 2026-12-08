/**
 * ReviewRequestsModal tests — card layout, category/status badges, relative date,
 * copy-link button, close request flow, credentials on fetches.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { ReviewRequestsModal } from '../../../src/components/modals/ReviewRequestsModal';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

const REQUESTS = [
  {
    id: 1,
    category: 'ambianceSounds',
    file: 'rain.mp3',
    contexts: '["storm"]',
    created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    status: 'pending',
    sound_url: 'https://example.com/rain.mp3',
    requested_by: 'alice',
  },
  {
    id: 2,
    category: 'soundboard',
    file: 'sword.mp3',
    contexts: '[]',
    created_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    status: 'closed',
  },
];

function renderModal() {
  return render(
    <MantineProvider>
      <ReviewRequestsModal opened onClose={jest.fn()} />
    </MantineProvider>
  );
}

describe('ReviewRequestsModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => REQUESTS,
    });
  });

  it('fetches /get-requests with credentials when opened', async () => {
    renderModal();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/get-requests');
    expect(init.credentials).toBe('include');
  });

  it('renders one card per request with badges and relative date', async () => {
    renderModal();
    expect(await screen.findByText('rain.mp3')).toBeTruthy();
    expect(screen.getByText('sword.mp3')).toBeTruthy();
    // category badges mapped to UI labels
    expect(screen.getByText('Ambiance')).toBeTruthy();
    expect(screen.getByText('Soundboard')).toBeTruthy();
    // status badges
    expect(screen.getByText('pending')).toBeTruthy();
    expect(screen.getByText('closed')).toBeTruthy();
    // relative dates + requester
    expect(screen.getByText(/30 min ago/)).toBeTruthy();
    expect(screen.getByText(/3 h ago/)).toBeTruthy();
    expect(screen.getByText(/by alice/)).toBeTruthy();
  });

  it('shows a copy-link button only when sound_url is present', async () => {
    renderModal();
    await screen.findByText('rain.mp3');
    expect(screen.getByLabelText('Copy source link')).toBeTruthy();
    expect(screen.getAllByLabelText('Copy source link')).toHaveLength(1);
  });

  it('shows the source URL as a link', async () => {
    renderModal();
    const link = (await screen.findByText('https://example.com/rain.mp3')).closest('a');
    expect(link?.getAttribute('href')).toBe('https://example.com/rain.mp3');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('disables Close on already-closed requests and closes pending ones via /close-request', async () => {
    renderModal();
    await screen.findByText('rain.mp3');
    const closeButtons = screen.getAllByRole('button', { name: 'Close' });
    expect(closeButtons[1]).toHaveProperty('disabled', true);
    expect(closeButtons[0]).toHaveProperty('disabled', false);

    fireEvent.click(closeButtons[0]);
    await waitFor(() =>
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/close-request',
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
          body: JSON.stringify({ requestId: 1 }),
        })
      )
    );
    // closed request disappears from the list
    await waitFor(() => expect(screen.queryByText('rain.mp3')).toBeNull());
    expect(screen.getByText('sword.mp3')).toBeTruthy();
  });

  it('shows an empty state when there are no requests', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => [] });
    renderModal();
    expect(await screen.findByText('No pending requests.')).toBeTruthy();
  });

  it('shows an error notification when the fetch fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 500 });
    renderModal();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const { notifications } = await import('@mantine/notifications');
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(expect.objectContaining({ color: 'red' }))
    );
  });
});
