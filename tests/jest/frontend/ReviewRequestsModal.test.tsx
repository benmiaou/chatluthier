/**
 * ReviewRequestsModal tests — card layout, category/status badges, relative date,
 * copy-link button, close request flow, credentials on fetches.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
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
    // flush any pending state updater so the setRequests callback is executed
    await act(async () => {});
    expect(screen.getByText('No pending requests.')).toBeTruthy();
  });

  it('shows a failure notification when closing a request fails and keeps it in the list', async () => {
    const { notifications } = await import('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url === '/close-request') {
        return Promise.resolve({ ok: false, status: 500, text: async () => 'boom' });
      }
      return Promise.resolve({ ok: true, json: async () => REQUESTS });
    });
    renderModal();
    await screen.findByText('rain.mp3');
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Failed to close request', color: 'red' })
      )
    );
    // still in the list
    expect(screen.getByText('rain.mp3')).toBeTruthy();
  });

  it('does not fetch when closed', () => {
    render(
      <MantineProvider>
        <ReviewRequestsModal opened={false} onClose={jest.fn()} />
      </MantineProvider>
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('treats a non-array response as an empty list', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ nope: 1 }),
    });
    renderModal();
    expect(await screen.findByText('No pending requests.')).toBeTruthy();
    // flush any pending state updater so the setRequests callback is executed
    await act(async () => {});
    expect(screen.getByText('No pending requests.')).toBeTruthy();
  });

  it('falls back to "Unknown error" when the fetch rejects with a non-Error', async () => {
    const { notifications } = await import('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockRejectedValue('network down');
    renderModal();
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Failed to load requests: Unknown error', color: 'red' })
      )
    );
  });

  it('shows a loader while the request is in flight', async () => {
    let resolveFetch: (v: unknown) => void = () => {};
    (globalThis.fetch as jest.Mock).mockImplementation(
      () => new Promise((res) => (resolveFetch = res))
    );
    renderModal();
    await waitFor(() => expect(document.body.querySelector('[class*="Loader"]')).toBeTruthy());
    resolveFetch({ ok: true, json: async () => REQUESTS });
    expect(await screen.findByText('rain.mp3')).toBeTruthy();
  });

  it('renders unknown categories raw and unknown statuses with the gray fallback', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: 9,
          category: 'weird-type',
          file: 'mystery.mp3',
          status: 'archived',
          created_at: new Date().toISOString(),
        },
      ],
    });
    renderModal();
    expect(await screen.findByText('mystery.mp3')).toBeTruthy();
    expect(screen.getByText('weird-type')).toBeTruthy();
    expect(screen.getByText('archived')).toBeTruthy();
  });

  it('switches the copy-link button to its copied state', async () => {
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
    renderModal();
    await screen.findByText('rain.mp3');
    const btn = screen.getByLabelText('Copy source link');
    fireEvent.click(btn);
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://example.com/rain.mp3')
    );
    // copied state: the ActionIcon switches to the teal color
    await waitFor(() => expect(btn.getAttribute('style') ?? '').toContain('teal'));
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
