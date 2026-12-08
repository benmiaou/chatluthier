/**
 * RequestSoundModal tests — native Select for category (API value via SOUNDS_TYPE),
 * URL validation, payload shape, credentials.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { RequestSoundModal } from '../../../src/components/modals/RequestSoundModal';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

// Mantine Combobox dropdown does not open under jsdom — replace Select with native <select>
jest.mock('@mantine/core', () => {
  const actual = jest.requireActual('@mantine/core');
  return {
    ...actual,
    Select: ({
      label,
      value,
      onChange,
      data,
    }: {
      label: string;
      value: string | null;
      onChange: (v: string | null) => void;
      data: { value: string; label: string }[];
    }) => (
      <select
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      >
        {data.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </select>
    ),
  };
});

function renderModal(props: Partial<Parameters<typeof RequestSoundModal>[0]> = {}) {
  return render(
    <MantineProvider>
      <RequestSoundModal opened onClose={jest.fn()} {...props} />
    </MantineProvider>
  );
}

function fillForm({ name = 'Thunder', url = 'https://example.com/t.mp3' } = {}) {
  fireEvent.change(screen.getByRole('textbox', { name: /Sound name/ }), {
    target: { value: name },
  });
  fireEvent.change(screen.getByRole('textbox', { name: /Sound URL/ }), { target: { value: url } });
}

describe('RequestSoundModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ serverContexts: [], userContexts: [] }),
    });
  });

  it('renders a labelled native category select with the 3 categories', () => {
    renderModal();
    const select = screen.getByLabelText(/Category/) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    const labels = Array.from(select.options).map((o) => o.textContent);
    expect(labels).toEqual(['Background music', 'Ambiance', 'Soundboard']);
    expect(select.value).toBe('soundboard');
  });

  it('submits the API category value (not the UI label) with credentials', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({}) });
    const onClose = jest.fn();
    renderModal({ onClose });
    fillForm();
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: 'ambiance' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [, init] = (globalThis.fetch as jest.Mock).mock.calls.find(
      (c) => c[0] === '/request-sound'
    ) as [string, RequestInit];
    expect(init.credentials).toBe('include');
    const body = JSON.parse(init.body as string);
    expect(body.category).toBe('ambianceSounds');
    expect(body.file).toBe('Thunder');
    expect(body.soundUrl).toBe('https://example.com/t.mp3');
    expect(body.contexts).toEqual([]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('rejects URLs not starting with http', () => {
    renderModal();
    fillForm({ url: 'ftp://nope' });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
    expect(globalThis.fetch).not.toHaveBeenCalledWith('/request-sound', expect.anything());
  });

  it('requires a name and a URL before submitting', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
    expect(
      (globalThis.fetch as jest.Mock).mock.calls.filter((c) => c[0] === '/request-sound')
    ).toHaveLength(0);
  });

  it('shows "Sound name is required" when only the URL is filled', async () => {
    const { notifications } = await import('@mantine/notifications');
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /Sound URL/ }), {
      target: { value: 'https://example.com/t.mp3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Sound name is required', color: 'red' })
    );
    expect(
      (globalThis.fetch as jest.Mock).mock.calls.filter((c) => c[0] === '/request-sound')
    ).toHaveLength(0);
  });

  it('shows "Sound URL is required" when only the name is filled', async () => {
    const { notifications } = await import('@mantine/notifications');
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /Sound name/ }), {
      target: { value: 'Thunder' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Sound URL is required', color: 'red' })
    );
    expect(
      (globalThis.fetch as jest.Mock).mock.calls.filter((c) => c[0] === '/request-sound')
    ).toHaveLength(0);
  });

  it('shows a failure notification when the submit request fails', async () => {
    const { notifications } = await import('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'boom',
    });
    renderModal();
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Failed to submit request', color: 'red' })
      )
    );
  });
});

describe('RequestSoundModal — branch fallbacks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ serverContexts: [], userContexts: [] }),
    });
  });

  it('clearing the category select falls back to soundboard (null -> default)', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({}) });
    renderModal();
    fillForm();
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: 'ambiance' } });
    // simulate Mantine calling onChange(null) (e.g. cleared value)
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [, init] = (globalThis.fetch as jest.Mock).mock.calls.find(
      (c) => c[0] === '/request-sound'
    ) as [string, RequestInit];
    expect(JSON.parse(init.body as string).category).toBe('soundboard');
  });
});
