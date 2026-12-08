/**
 * SoundLibraryModal deep tests — save payloads per mode, dirty tracking,
 * onSoundsLoaded mapping, grid rendering, and every SoundCard callback.
 * The hook useEditSoundsBase is mocked (covered separately); SoundCard is
 * mocked with buttons that fire each callback.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import { SoundLibraryModal } from '../../../src/components/modals/SoundLibraryModal';
import type { SoundEdit } from '../../../src/components/modals/editSoundsShared';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

// capture the options the modal passes to the hook
let mockHookOptions: {
  buildFetchUrl: (cat: string) => string;
  onSoundsLoaded: (mapped: unknown, raw: unknown) => void;
};

const baseHook = {
  sounds: [] as SoundEdit[],
  edits: {} as Record<string, boolean>,
  contextEdits: {} as Record<string, string[]>,
  creditEdits: {} as Record<string, string>,
  // apply functional updates so the modal's updater arrows are really executed
  setCreditEdits: jest.fn((u: unknown) => {
    if (typeof u === 'function') {
      (u as (prev: Record<string, string>) => Record<string, string>)(mockHookState.creditEdits);
    }
  }),
  selectedCategory: 'ambiance' as string,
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
  useEditSoundsBase: (opts: typeof mockHookOptions) => {
    mockHookOptions = opts;
    return mockHookState;
  },
}));

// capture the latest props of each rendered SoundCard
const mockCardProps: Record<string, Record<string, unknown>> = {};

interface MockCardProps {
  sound: SoundEdit;
  imageUrl?: string;
  contextBadges: string[];
  onToggle: (b: boolean) => void;
  onToggleEdit: () => void;
  onPlayPause: () => void;
  onStop: () => void;
  onContextsChange: (c: string[]) => void;
  onTuplesChange: (t: [string, string][]) => void;
  onCreditChange: (c: string) => void;
  onImageFileChange: (f: File | null) => void;
}

function MockSoundCard(props: MockCardProps) {
  // capture props during render for assertions — intentional in this mock
  // eslint-disable-next-line react-hooks/immutability
  mockCardProps[props.sound.filename] = props as unknown as Record<string, unknown>;
  const tid = (name: string) => `${name}-${props.sound.filename}`;
  return (
    <div data-testid={`card-${props.sound.filename}`}>
      <span data-testid={`img-${props.sound.filename}`}>{String(props.imageUrl ?? 'noimg')}</span>
      <span data-testid={`badges-${props.sound.filename}`}>{props.contextBadges.join('|')}</span>
      <button data-testid={tid('toggle')} onClick={() => props.onToggle(false)} />
      <button data-testid={tid('edit')} onClick={() => props.onToggleEdit()} />
      <button data-testid={tid('play')} onClick={() => props.onPlayPause()} />
      <button data-testid={tid('stop')} onClick={() => props.onStop()} />
      <button data-testid={tid('ctx')} onClick={() => props.onContextsChange(['a', 'b'])} />
      <button
        data-testid={tid('tuples')}
        onClick={() => props.onTuplesChange([['calm', 'rain']])}
      />
      <button data-testid={tid('credit')} onClick={() => props.onCreditChange('CC-BY')} />
      <button
        data-testid={tid('imgfile')}
        onClick={() => props.onImageFileChange(new File(['x'], 'i.png', { type: 'image/png' }))}
      />
      <button data-testid={tid('imgnull')} onClick={() => props.onImageFileChange(null)} />
    </div>
  );
}

jest.mock('../../../src/components/modals/SoundCard', () => ({
  SoundCard: (props: MockCardProps) => MockSoundCard(props),
}));

const AMBIANCE: SoundEdit = {
  id: '1',
  name: 'Rain',
  filename: 'rain.mp3',
  category: 'ambiance',
  contexts: ['storm'],
  credit: '',
  isEnabled: true,
};
const BG: SoundEdit = {
  id: '2',
  name: 'Calm',
  filename: 'calm.mp3',
  category: 'background',
  contexts: [['calm', 'rain']],
  credit: 'Author',
  isEnabled: true,
};

function renderModal(props: Partial<Parameters<typeof SoundLibraryModal>[0]> = {}) {
  return render(
    <MantineProvider>
      <SoundLibraryModal opened onClose={jest.fn()} mode="user" userId="u1" {...props} />
    </MantineProvider>
  );
}

function lastFetchCall() {
  const calls = (globalThis.fetch as jest.Mock).mock.calls;
  return calls[calls.length - 1] as [string, RequestInit];
}

describe('SoundLibraryModal — hook wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock)
      .mockReset()
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    mockHookState = { ...baseHook, sounds: [AMBIANCE], filteredSounds: [AMBIANCE] };
  });

  it('buildFetchUrl: admin hits the raw endpoint, user with id gets ?userId=, anonymous gets the plain endpoint', () => {
    renderModal({ mode: 'admin' });
    expect(mockHookOptions.buildFetchUrl('background')).toBe('/backgroundMusic');
    expect(mockHookOptions.buildFetchUrl('ambiance')).toBe('/ambianceSounds');
    renderModal({ mode: 'user', userId: 'u1' });
    expect(mockHookOptions.buildFetchUrl('soundboard')).toBe('/soundboard?userId=u1');
    renderModal({ mode: 'user', userId: null });
    expect(mockHookOptions.buildFetchUrl('ambiance')).toBe('/ambianceSounds');
  });

  it('onSoundsLoaded maps imageFile/image_file and parses tuple + legacy contexts', () => {
    // ambiance card: image mapped from imageFile
    mockHookState = {
      ...baseHook,
      selectedCategory: 'ambiance',
      sounds: [{ ...AMBIANCE, filename: 'a.mp3' }],
      filteredSounds: [{ ...AMBIANCE, filename: 'a.mp3' }],
    };
    renderModal();
    act(() =>
      mockHookOptions.onSoundsLoaded(
        [],
        [
          {
            filename: 'a.mp3',
            imageFile: 'a.png',
            contexts: [['calm', 'rain'], '(intense, battle)'],
          },
          { filename: 'b.mp3', image_file: 'b.png', contexts: [] },
          { filename: 'c.mp3', contexts: ['plain'] },
        ]
      )
    );
    expect(screen.getByTestId('img-a.mp3').textContent).toBe('/assets/images/backgrounds/a.png');
  });

  it('onSoundsLoaded parses tuple + legacy contexts into backgroundTuples; no imageUrl for background', () => {
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [{ ...BG, filename: 'a.mp3' }],
      filteredSounds: [{ ...BG, filename: 'a.mp3' }],
    };
    renderModal();
    act(() =>
      mockHookOptions.onSoundsLoaded(
        [],
        [
          {
            filename: 'a.mp3',
            image_file: 'a.png',
            contexts: [['calm', 'rain'], '(intense, battle)'],
          },
        ]
      )
    );
    expect(mockCardProps['a.mp3'].backgroundTuples).toEqual([
      ['calm', 'rain'],
      ['intense', 'battle'],
    ]);
    // imageUrl only for ambiance: background card with image gets no imageUrl
    expect(screen.getByTestId('img-a.mp3').textContent).toBe('noimg');
  });
});

describe('SoundLibraryModal — rendering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock)
      .mockReset()
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    mockHookState = { ...baseHook, sounds: [AMBIANCE], filteredSounds: [AMBIANCE] };
  });

  it('shows a loader while loading', () => {
    mockHookState = { ...baseHook, loading: true };
    renderModal();
    expect(document.body.querySelector('[class*="Loader"]')).toBeTruthy();
  });

  it('shows the empty-search message when no sounds match', () => {
    mockHookState = { ...baseHook, filteredSounds: [] };
    renderModal();
    expect(screen.getByText('No sounds found matching your search.')).toBeTruthy();
  });

  it('shows singular/plural sound count and forwards the search input', () => {
    const one = renderModal();
    expect(screen.getByText('1 sound')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Search sounds...'), { target: { value: 'rai' } });
    expect(mockHookState.setSearchTerm).toHaveBeenCalledWith('rai');
    one.unmount();
    mockHookState = { ...baseHook, sounds: [AMBIANCE, BG], filteredSounds: [AMBIANCE, BG] };
    renderModal();
    expect(screen.getByText('2 sounds')).toBeTruthy();
  });

  it('switches category via the segmented control', () => {
    renderModal();
    fireEvent.click(screen.getByText('Soundboard'));
    expect(mockHookState.setSelectedCategory).toHaveBeenCalledWith('soundboard');
  });

  it('wires every SoundCard callback to the hook handlers', () => {
    renderModal();
    fireEvent.click(screen.getByTestId('toggle-rain.mp3'));
    expect(mockHookState.handleToggle).toHaveBeenCalledWith('rain.mp3', false);
    fireEvent.click(screen.getByTestId('play-rain.mp3'));
    expect(mockHookState.handlePlayPause).toHaveBeenCalledWith('rain.mp3');
    fireEvent.click(screen.getByTestId('stop-rain.mp3'));
    expect(mockHookState.handleStop).toHaveBeenCalledWith('rain.mp3');
    fireEvent.click(screen.getByTestId('ctx-rain.mp3'));
    expect(mockHookState.handleContextChange).toHaveBeenCalledWith('rain.mp3', ['a', 'b']);
    fireEvent.click(screen.getByTestId('edit-rain.mp3'));
    expect(mockHookState.setEditingSoundId).toHaveBeenCalledWith('1');
  });

  it('toggles editing off when the card is already being edited', () => {
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      editingSoundId: '1',
    };
    renderModal();
    fireEvent.click(screen.getByTestId('edit-rain.mp3'));
    expect(mockHookState.setEditingSoundId).toHaveBeenCalledWith(null);
  });

  it('maps array contexts to "a, b" badge labels', () => {
    mockHookState = {
      ...baseHook,
      sounds: [{ ...BG, category: 'ambiance', contexts: [['calm', 'rain']] }],
      filteredSounds: [{ ...BG, category: 'ambiance', contexts: [['calm', 'rain']] }],
    };
    renderModal();
    expect(screen.getByTestId('badges-calm.mp3').textContent).toBe('calm, rain');
  });

  it('save button is disabled with no dirty changes and shows the dirty count', () => {
    const d = renderModal();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    d.unmount();
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      edits: { 'rain.mp3': false },
      contextEdits: { 'rain.mp3': ['x'] },
    };
    renderModal();
    expect(screen.getByRole('button', { name: 'Save changes (2)' })).toBeEnabled();
  });

  it('admin sees the Add New Sound button only when onAddSound is provided', () => {
    const onAddSound = jest.fn();
    const a = renderModal({ mode: 'admin', onAddSound });
    fireEvent.click(screen.getByRole('button', { name: 'Add New Sound' }));
    expect(onAddSound).toHaveBeenCalledTimes(1);
    a.unmount();
    const b = renderModal({ mode: 'admin' });
    expect(screen.queryByRole('button', { name: 'Add New Sound' })).toBeNull();
    b.unmount();
    renderModal({ mode: 'user', onAddSound });
    expect(screen.queryByRole('button', { name: 'Add New Sound' })).toBeNull();
  });
});

describe('SoundLibraryModal — save payloads', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock)
      .mockReset()
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    mockHookState = { ...baseHook, sounds: [AMBIANCE], filteredSounds: [AMBIANCE] };
  });

  it('user mode, non-background: saves edits with contexts and context-only edits via /update-user-sounds-batch', async () => {
    const onClose = jest.fn();
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      edits: { 'rain.mp3': false },
      contextEdits: { 'rain.mp3': ['x'] },
    };
    renderModal({ onClose });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, opts] = lastFetchCall();
    expect(url).toBe('/update-user-sounds-batch');
    const body = JSON.parse(String(opts.body));
    expect(body).toEqual({
      userId: 'u1',
      soundsType: 'ambianceSounds',
      changes: [{ filename: 'rain.mp3', isEnabled: false, contexts: ['x'] }],
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('user mode, non-background: context-only edit is sent without isEnabled', async () => {
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      contextEdits: { 'rain.mp3': ['x'] },
    };
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const body = JSON.parse(String(lastFetchCall()[1].body));
    expect(body.changes).toEqual([{ filename: 'rain.mp3', contexts: ['x'] }]);
  });

  it('user mode, background: only dirty sounds are sent, with tuples and toggle', async () => {
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [BG],
      filteredSounds: [BG],
      edits: { 'calm.mp3': false },
    };
    renderModal();
    // load tuples then mark dirty via the card callback
    mockHookOptions.onSoundsLoaded(
      [],
      [{ filename: 'calm.mp3', contexts: [['calm', 'rain'], '(intense, battle)'] }]
    );
    fireEvent.click(screen.getByTestId('tuples-calm.mp3'));
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, opts] = lastFetchCall();
    expect(url).toBe('/update-user-sounds-batch');
    const body = JSON.parse(String(opts.body));
    expect(body.soundsType).toBe('backgroundMusic');
    expect(body.changes).toEqual([
      { filename: 'calm.mp3', isEnabled: false, contexts: [['calm', 'rain']] },
    ]);
  });

  it('successful save notifies teal and closes', async () => {
    const onClose = jest.fn();
    const { notifications } = jest.requireMock('@mantine/notifications');
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      edits: { 'rain.mp3': false },
    };
    renderModal({ onClose });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifications.show).toHaveBeenCalledWith(expect.objectContaining({ color: 'teal' }));
  });

  it('admin mode: saves the full playlist as JSON with merged edits/credits/contexts', async () => {
    const onClose = jest.fn();
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [BG],
      filteredSounds: [BG],
      edits: { 'calm.mp3': false },
      creditEdits: { 'calm.mp3': 'CC-BY' },
    };
    renderModal({ mode: 'admin', onClose });
    mockHookOptions.onSoundsLoaded([], [{ filename: 'calm.mp3', contexts: [['calm', 'rain']] }]);
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, opts] = lastFetchCall();
    expect(url).toBe('/update-main-playlist');
    expect(opts.method).toBe('POST');
    const body = JSON.parse(String(opts.body));
    expect(body.soundsType).toBe('backgroundMusic');
    expect(body.sounds).toHaveLength(1);
    expect(body.sounds[0]).toMatchObject({
      filename: 'calm.mp3',
      display_name: 'Calm',
      isEnabled: false,
      credit: 'CC-BY',
      contexts: [['calm', 'rain']],
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('admin mode with a File upload switches to apiUpload FormData with fileMapping', async () => {
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
    };
    renderModal({ mode: 'admin' });
    fireEvent.click(screen.getByTestId('imgfile-rain.mp3'));
    // dirty via credit edit so the save button enables
    fireEvent.click(screen.getByTestId('credit-rain.mp3'));
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, opts] = lastFetchCall();
    expect(url).toBe('/update-main-playlist');
    expect(opts.method).toBe('POST');
    const fd = opts.body as FormData;
    expect(fd).toBeInstanceOf(FormData);
    expect(fd.get('soundsType')).toBe('ambianceSounds');
    const mapping = JSON.parse(String(fd.get('fileMapping')));
    expect(mapping['upload_0_i.png']).toBe('rain.mp3');
    expect(fd.get('imageFiles')).toBeTruthy();
    expect(JSON.parse(String(fd.get('sounds')))[0].filename).toBe('rain.mp3');
  });

  it('null image file change is ignored', () => {
    renderModal({ mode: 'admin' });
    fireEvent.click(screen.getByTestId('imgnull-rain.mp3'));
    // no crash, no dirty credit: save stays disabled unless other edits
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('failed save shows the error notification and does not close', async () => {
    const { notifications } = jest.requireMock('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'server exploded',
    });
    const onClose = jest.fn();
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      edits: { 'rain.mp3': false },
    };
    renderModal({ onClose });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({
          color: 'red',
          message: expect.stringContaining('Failed to save'),
        })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('successful save dispatches the soundsUpdated event', async () => {
    const listener = jest.fn();
    window.addEventListener('soundsUpdated', listener);
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      edits: { 'rain.mp3': false },
    };
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(listener).toHaveBeenCalled());
    window.removeEventListener('soundsUpdated', listener);
  });
});

describe('SoundLibraryModal — fallback branches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock)
      .mockReset()
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    mockHookState = { ...baseHook, sounds: [AMBIANCE], filteredSounds: [AMBIANCE] };
  });

  it('user mode, background: tuple-only dirty sound is sent without isEnabled', async () => {
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [BG],
      filteredSounds: [BG],
    };
    renderModal();
    mockHookOptions.onSoundsLoaded([], [{ filename: 'calm.mp3', contexts: [['calm', 'rain']] }]);
    fireEvent.click(screen.getByTestId('tuples-calm.mp3'));
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, opts] = lastFetchCall();
    expect(url).toBe('/update-user-sounds-batch');
    const body = JSON.parse(String(opts.body));
    expect(body.changes).toEqual([{ filename: 'calm.mp3', contexts: [['calm', 'rain']] }]);
  });

  it('user mode, background: toggle-only dirty sound is sent without contexts', async () => {
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [BG],
      filteredSounds: [BG],
      edits: { 'calm.mp3': true },
    };
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const body = JSON.parse(String(lastFetchCall()[1].body));
    expect(body.changes).toEqual([{ filename: 'calm.mp3', isEnabled: true }]);
  });

  it('admin mode: sparse sound falls back to filename display_name, isEnabled true, credit ""', async () => {
    const SPARSE: SoundEdit = {
      ...AMBIANCE,
      id: '9',
      filename: 'sparse.mp3',
      name: undefined,
      display_name: undefined,
      credit: undefined,
      isEnabled: undefined,
      contexts: undefined,
    } as SoundEdit;
    mockHookState = {
      ...baseHook,
      selectedCategory: 'ambiance',
      sounds: [SPARSE],
      filteredSounds: [SPARSE],
    };
    renderModal({ mode: 'admin' });
    // image upload makes the sound dirty and switches the save to the FormData path
    fireEvent.click(screen.getByTestId('imgfile-sparse.mp3'));
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const fd = lastFetchCall()[1].body as FormData;
    expect(fd).toBeInstanceOf(FormData);
    const saved = JSON.parse(String(fd.get('sounds')));
    expect(saved[0].display_name).toBe('sparse.mp3');
    expect(saved[0].isEnabled).toBe(true);
    expect(saved[0].credit).toBe('');
    expect(saved[0].contexts).toEqual([]);
  });

  it('renders a sparse sound with fallback card props (enabled, credit, badges, direct imageFile)', () => {
    const SPARSE: SoundEdit = {
      ...AMBIANCE,
      id: '9',
      filename: 'sparse.mp3',
      credit: undefined,
      isEnabled: undefined,
      contexts: undefined,
      imageFile: 'direct.png',
    } as SoundEdit;
    mockHookState = {
      ...baseHook,
      selectedCategory: 'ambiance',
      sounds: [SPARSE],
      filteredSounds: [SPARSE],
    };
    renderModal();
    const props = mockCardProps['sparse.mp3'];
    expect(props.enabled).toBe(true);
    expect(props.credit).toBe('');
    expect(props.contextBadges).toEqual([]);
    // imageUrl comes straight from sound.imageFile when no loaded image overrides it
    expect(screen.getByTestId('img-sparse.mp3').textContent).toBe(
      '/assets/images/backgrounds/direct.png'
    );
  });

  it('failed user save with a non-Error rejection shows "Unknown error"', async () => {
    const { notifications } = jest.requireMock('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockReset().mockRejectedValue('network down');
    mockHookState = {
      ...baseHook,
      sounds: [AMBIANCE],
      filteredSounds: [AMBIANCE],
      edits: { 'rain.mp3': false },
    };
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ color: 'red', message: 'Failed to save: Unknown error' })
      )
    );
  });
});

describe('SoundLibraryModal — admin background fallbacks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock)
      .mockReset()
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    mockHookState = { ...baseHook, sounds: [BG], filteredSounds: [BG] };
  });

  it('admin mode, background: sound without contexts is saved with parsed empty contexts', async () => {
    const NOCTX: SoundEdit = { ...BG, contexts: undefined } as SoundEdit;
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [NOCTX],
      filteredSounds: [NOCTX],
      edits: { 'calm.mp3': false },
    };
    renderModal({ mode: 'admin' });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, opts] = lastFetchCall();
    expect(url).toBe('/update-main-playlist');
    const body = JSON.parse(String(opts.body));
    expect(body.sounds[0].contexts).toEqual([]);
    expect(body.sounds[0].isEnabled).toBe(false);
  });

  it('admin mode: tuple change does not mark the sound dirty in the user background set', () => {
    mockHookState = {
      ...baseHook,
      selectedCategory: 'background',
      sounds: [BG],
      filteredSounds: [BG],
    };
    renderModal({ mode: 'admin' });
    // admin tuple edits update backgroundTuples but must NOT touch dirtyBackground
    fireEvent.click(screen.getByTestId('tuples-calm.mp3'));
    // still no dirty change -> save stays disabled
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('credit edit applies the functional update through the hook setter', () => {
    renderModal({ mode: 'admin' });
    fireEvent.click(screen.getByTestId('credit-calm.mp3'));
    expect(mockHookState.setCreditEdits).toHaveBeenCalledWith(expect.any(Function));
  });
});
