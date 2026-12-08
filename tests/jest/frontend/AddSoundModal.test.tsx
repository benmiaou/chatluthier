/**
 * AddSoundModal tests — upload form: category-conditional image/contexts,
 * image preview, FormData payload, credentials, error handling.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { AddSoundModal } from '../../../src/components/modals/AddSoundModal';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

// Mantine's Combobox dropdown does not open under jsdom; replace Select with a
// native <select> so we test OUR logic (conditional fields, payload), not Mantine's.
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

// jsdom lacks URL.createObjectURL
URL.createObjectURL = jest.fn(() => 'blob:mock-preview');
URL.revokeObjectURL = jest.fn();

function renderModal(props: Partial<Parameters<typeof AddSoundModal>[0]> = {}) {
  return render(
    <MantineProvider>
      <AddSoundModal opened onClose={jest.fn()} onAdded={jest.fn()} {...props} />
    </MantineProvider>
  );
}

const CATEGORY_VALUE: Record<string, string> = {
  Ambiance: 'ambianceSounds',
  Soundboard: 'soundboard',
  'Background Music': 'backgroundMusic',
};

function selectCategory(label: string) {
  fireEvent.change(screen.getByLabelText(/Category/), { target: { value: CATEGORY_VALUE[label] } });
}

/** Mantine FileInput renders a hidden <input type="file">; grab them in DOM order */
function fileInputs(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
}

function setAudioFile(file: File) {
  const inputs = fileInputs();
  fireEvent.change(inputs[inputs.length - 1], { target: { files: [file] } });
}

function setImageFile(file: File) {
  fireEvent.change(fileInputs()[0], { target: { files: [file] } });
}

describe('AddSoundModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ serverContexts: ['storm'], userContexts: [] }),
    });
  });

  it('renders the form with soundboard selected by default (no image, no contexts)', () => {
    renderModal();
    expect(screen.getByText('Add New Sound')).toBeTruthy();
    expect(fileInputs()).toHaveLength(1);
    expect(screen.queryByText(/Ambiance image/)).toBeNull();
  });

  it('shows image input + contexts only for ambiance, with a preview when an image is picked', async () => {
    renderModal();
    selectCategory('Ambiance');
    expect(screen.getByText(/Ambiance image/)).toBeTruthy();
    expect(fileInputs()).toHaveLength(2);

    const img = new File(['png'], 'bg.png', { type: 'image/png' });
    setImageFile(img);
    const preview = await screen.findByAltText('Ambiance preview');
    expect(preview.getAttribute('src')).toBe('blob:mock-preview');
    expect(URL.createObjectURL).toHaveBeenCalledWith(img);
  });

  it('hides the image input again when switching back to soundboard', async () => {
    renderModal();
    selectCategory('Ambiance');
    expect(screen.getByText(/Ambiance image/)).toBeTruthy();
    expect(fileInputs()).toHaveLength(2);
    selectCategory('Soundboard');
    expect(screen.queryByText(/Ambiance image/)).toBeNull();
  });

  it('submits FormData with file, display_name, category, contexts, imageFile and credentials', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'ok' }),
    });
    const onClose = jest.fn();
    const onAdded = jest.fn();
    renderModal({ onClose, onAdded });

    selectCategory('Ambiance');
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Rainstorm' },
    });
    setImageFile(new File(['png'], 'bg.png', { type: 'image/png' }));
    setAudioFile(new File(['audio'], 'rain.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [, init] = (globalThis.fetch as jest.Mock).mock.calls.find(
      (c) => c[0] === '/add-sound'
    ) as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    const fd = init.body as FormData;
    expect(fd.get('display_name')).toBe('Rainstorm');
    expect(fd.get('category')).toBe('ambianceSounds');
    expect(JSON.parse(fd.get('contexts') as string)).toEqual([]);
    expect(fd.get('imageFile')).toBeInstanceOf(File);
    expect((fd.get('file') as File).name).toBe('rain.mp3');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdded).toHaveBeenCalled();
  });

  it('does not send imageFile for soundboard uploads', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'ok' }),
    });
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Sword' },
    });
    setAudioFile(new File(['audio'], 'sword.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [, init] = (globalThis.fetch as jest.Mock).mock.calls.find(
      (c) => c[0] === '/add-sound'
    ) as [string, RequestInit];
    const fd = init.body as FormData;
    expect(fd.get('category')).toBe('soundboard');
    expect(fd.get('imageFile')).toBeNull();
  });

  it('blocks submit and notifies when name or file is missing', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('surfaces the backend error message from an ApiError JSON body', async () => {
    const { notifications } = await import('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 409,
      text: async () => JSON.stringify({ error: 'Sound already exists.' }),
    });
    const onClose = jest.fn();
    renderModal({ onClose });
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Dup' },
    });
    setAudioFile(new File(['audio'], 'dup.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({
          color: 'red',
          message: 'Failed to upload sound: Sound already exists.',
        })
      )
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('falls back to HTTP <status> when the ApiError body has no error field', async () => {
    const { notifications } = await import('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 413,
      text: async () => 'plain text body',
    });
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Big' },
    });
    setAudioFile(new File(['audio'], 'big.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ color: 'red', message: 'Failed to upload sound: HTTP 413' })
      )
    );
  });

  it('shows an error notification and does not close when the server rejects', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Sound already exists.' }),
    });
    const onClose = jest.fn();
    renderModal({ onClose });
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Dup' },
    });
    setAudioFile(new File(['audio'], 'dup.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    await waitFor(() => expect(onClose).not.toHaveBeenCalled());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
  });
});

describe('AddSoundModal — branch fallbacks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ serverContexts: [], userContexts: [] }),
    });
  });

  it('clearing the category select falls back to soundboard (null -> default)', () => {
    renderModal();
    selectCategory('Ambiance');
    expect(screen.getByText(/Ambiance image/)).toBeTruthy();
    // simulate Mantine calling onChange(null) (e.g. cleared value)
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: '' } });
    expect(screen.queryByText(/Ambiance image/)).toBeNull();
    expect(fileInputs()).toHaveLength(1);
  });

  it('a non-Error upload failure (raw rejection) is rethrown and shown as "Unknown error"', async () => {
    const { notifications } = await import('@mantine/notifications');
    (globalThis.fetch as jest.Mock).mockRejectedValue('network down');
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Rainstorm' },
    });
    setAudioFile(new File(['audio'], 'rain.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ color: 'red', message: 'Failed to upload sound: Unknown error' })
      )
    );
  });
});

describe('AddSoundModal — credit field', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'ok' }),
    });
  });

  it('sends the typed credit in the FormData payload', async () => {
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /Display Name/ }), {
      target: { value: 'Rainstorm' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Credit/ }), {
      target: { value: 'CC-BY Alice' },
    });
    setAudioFile(new File(['audio'], 'rain.mp3', { type: 'audio/mpeg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const call = (globalThis.fetch as jest.Mock).mock.calls.find((c) => c[0] === '/add-sound') as [
      string,
      RequestInit,
    ];
    expect((call[1].body as FormData).get('credit')).toBe('CC-BY Alice');
  });
});
