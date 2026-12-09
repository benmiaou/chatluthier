/**
 * SoundLibraryModal tests — unified user/admin library editor:
 * mode rendering, dirty counter on save, save endpoints per mode, sanitized credit.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { SoundLibraryModal } from '../../../src/components/modals/SoundLibraryModal';
import type { SoundEdit } from '../../../src/components/modals/editSoundsShared';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

const baseHook = {
  sounds: [] as SoundEdit[],
  setSounds: jest.fn(),
  edits: {} as Record<string, boolean>,
  contextEdits: {} as Record<string, string[]>,
  dispatch: jest.fn(),
  creditEdits: {} as Record<string, string>,
  setCreditEdits: jest.fn(),
  selectedCategory: 'ambiance' as const,
  setSelectedCategory: jest.fn(),
  loading: false,
  searchTerm: '',
  setSearchTerm: jest.fn(),
  editingSoundId: null as string | null,
  setEditingSoundId: jest.fn(),
  currentlyPlaying: null as string | null,
  isPlaying: false,
  filteredSounds: [] as SoundEdit[],
  handleToggle: jest.fn(),
  handlePlayPause: jest.fn(),
  handleStop: jest.fn(),
  handleContextChange: jest.fn(),
};

let mockHookState = { ...baseHook };

jest.mock('../../../src/hooks/useEditSoundsBase', () => ({
  useEditSoundsBase: () => mockHookState,
}));

const SOUNDS: SoundEdit[] = [
  {
    id: '1',
    name: 'Rain',
    filename: 'rain.mp3',
    category: 'ambiance',
    contexts: ['storm'],
    credit: '',
    isEnabled: true,
  },
  {
    id: '2',
    name: 'Sword',
    filename: 'sword.mp3',
    category: 'ambiance',
    contexts: [],
    credit: '<script>alert(1)</script>Author',
    isEnabled: true,
  },
];

function renderModal(props: Partial<Parameters<typeof SoundLibraryModal>[0]> = {}) {
  return render(
    <MantineProvider>
      <SoundLibraryModal opened onClose={jest.fn()} mode="user" userId="u1" {...props} />
    </MantineProvider>
  );
}

describe('SoundLibraryModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => [],
    });
    mockHookState = { ...baseHook, sounds: SOUNDS, filteredSounds: SOUNDS };
  });

  it('renders the user title and the 3 category tabs', () => {
    renderModal();
    expect(screen.getByText('Edit My Sounds')).toBeTruthy();
    expect(screen.getByText('Background music')).toBeTruthy();
    expect(screen.getByText('Ambiance')).toBeTruthy();
    expect(screen.getByText('Soundboard')).toBeTruthy();
  });

  it('renders the 3 category tabs as full-text tab buttons (regression: labels clipped under the search bar)', () => {
    renderModal();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Background music', 'Ambiance', 'Soundboard']);
  });

  it('renders the admin title and the Add New Sound button only in admin mode', () => {
    const onAddSound = jest.fn();
    const { unmount } = renderModal({ mode: 'admin', onAddSound });
    expect(screen.getByText('Edit Server Sounds (Admin)')).toBeTruthy();
    expect(screen.getByText('Add New Sound')).toBeTruthy();
    unmount();

    renderModal({ mode: 'user' });
    expect(screen.queryByText('Add New Sound')).toBeNull();
  });

  it('shows the sound count next to the search input', () => {
    renderModal();
    expect(screen.getByText('2 sounds')).toBeTruthy();
  });

  it('disables save when nothing is dirty and shows the dirty count otherwise', () => {
    renderModal();
    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    expect(saveBtn).toHaveProperty('disabled', true);
  });

  it('enables save with a count when edits exist (user mode)', async () => {
    mockHookState = {
      ...mockHookState,
      edits: { 'rain.mp3': false },
      contextEdits: { 'sword.mp3': ['combat'] },
    };
    const onClose = jest.fn();
    renderModal({ onClose });
    const saveBtn = screen.getByRole('button', { name: /save changes \(2\)/i });
    expect(saveBtn).toHaveProperty('disabled', false);

    fireEvent.click(saveBtn);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/update-user-sounds-batch');
    expect(init.credentials).toBe('include');
    const body = JSON.parse(init.body as string);
    expect(body.userId).toBe('u1');
    expect(body.soundsType).toBe('ambianceSounds');
    expect(body.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ filename: 'rain.mp3', isEnabled: false }),
        expect.objectContaining({ filename: 'sword.mp3', contexts: ['combat'] }),
      ])
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('admin mode saves the full playlist via /update-main-playlist as JSON', async () => {
    mockHookState = { ...mockHookState, creditEdits: { 'rain.mp3': 'Some Author' } };
    const onClose = jest.fn();
    renderModal({ mode: 'admin', onClose, userId: 'admin1' });
    const saveBtn = screen.getByRole('button', { name: /save changes \(1\)/i });
    fireEvent.click(saveBtn);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/update-main-playlist');
    expect(init.credentials).toBe('include');
    expect(init.headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(init.body as string);
    expect(body.soundsType).toBe('ambianceSounds');
    expect(body.sounds).toHaveLength(2);
    expect(body.sounds[0].credit).toBe('Some Author');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('sanitizes the credit HTML rendered in the card (XSS regression)', () => {
    renderModal();
    // Modal content is rendered in a portal on document.body
    const html = document.body.innerHTML;
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('alert(1)');
    expect(html).toContain('Author');
  });

  it('each card has a switch, an edit toggle and play/stop controls', () => {
    renderModal();
    expect(screen.getAllByRole('switch')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /play/i })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /stop/i })).toHaveLength(2);
  });

  it('shows context badges when not editing', () => {
    renderModal();
    expect(screen.getByText('storm')).toBeTruthy();
  });

  it('shows a loader while loading', () => {
    mockHookState = { ...mockHookState, loading: true, filteredSounds: [] };
    renderModal();
    expect(document.body.querySelector('[class*="mantine-Loader"]')).toBeTruthy();
    expect(screen.queryByText('Rain')).toBeNull();
  });
});
