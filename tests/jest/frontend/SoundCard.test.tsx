/**
 * SoundCard tests — both modes (user/admin), both edit targets (background tuples
 * vs ContextSelector), play/stop controls, credit rendering, image upload.
 */

import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import { SoundCard, type SoundCardProps } from '../../../src/components/modals/SoundCard';
import type { SoundEdit } from '../../../src/components/modals/editSoundsShared';

// Mantine Combobox dropdown does not open under jsdom — native <select> instead
jest.mock('@mantine/core', () => {
  const actual = jest.requireActual('@mantine/core');
  return {
    ...actual,
    Select: ({
      value,
      onChange,
      data,
    }: {
      value: string | null;
      onChange: (v: string | null) => void;
      data: (string | { value: string; label: string })[];
    }) => (
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        {data.map((d) => {
          const v = typeof d === 'string' ? d : d.value;
          const l = typeof d === 'string' ? d : d.label;
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
    ),
  };
});

jest.mock('../../../src/components/audio/ContextSelector', () => ({
  ContextSelector: ({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) => (
    <button data-testid="ctx-selector" onClick={() => onChange([...value, 'new-ctx'])}>
      {value.join(',')}
    </button>
  ),
}));

const baseSound: SoundEdit = {
  id: '1',
  name: 'Rain loop',
  filename: 'rain.mp3',
  category: 'ambiance',
  contexts: ['rain'],
  credit: '',
  isEnabled: true,
};

function makeProps(overrides: Partial<SoundCardProps> = {}): SoundCardProps {
  return {
    sound: baseSound,
    mode: 'user',
    category: 'ambiance',
    enabled: true,
    isEditing: false,
    isCurrent: false,
    isPlaying: false,
    credit: '',
    backgroundTuples: [],
    contextBadges: ['rain'],
    onToggle: jest.fn(),
    onToggleEdit: jest.fn(),
    onPlayPause: jest.fn(),
    onStop: jest.fn(),
    onContextsChange: jest.fn(),
    onTuplesChange: jest.fn(),
    onCreditChange: jest.fn(),
    onImageFileChange: jest.fn(),
    ...overrides,
  };
}

function renderCard(props: SoundCardProps) {
  return render(
    <MantineProvider>
      <SoundCard {...props} />
    </MantineProvider>
  );
}

describe('SoundCard', () => {
  it('renders the switch with the sound name and forwards toggles', () => {
    const props = makeProps();
    renderCard(props);
    const toggle = screen.getByRole('switch');
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(props.onToggle).toHaveBeenCalledWith(false);
  });

  it('shows the Edit button and calls onToggleEdit; shows Done while editing', () => {
    const props = makeProps();
    const { rerender } = renderCard(props);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(props.onToggleEdit).toHaveBeenCalledTimes(1);
    rerender(
      <MantineProvider>
        <SoundCard {...makeProps({ ...props, isEditing: true })} />
      </MantineProvider>
    );
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('Edit/Done sits in the bottom controls row with Play/Stop, not squeezed into the header (regression)', () => {
    renderCard(makeProps());
    const editBtn = screen.getByRole('button', { name: 'Edit' });
    const bottomRow = editBtn.parentElement as HTMLElement;
    expect(within(bottomRow).getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(within(bottomRow).getByRole('button', { name: 'Stop' })).toBeTruthy();
    // the row holding the sound-name switch must not contain the Edit button anymore
    expect(bottomRow.contains(screen.getByRole('switch'))).toBe(false);
  });

  it('renders the thumbnail image when imageUrl is provided', () => {
    const { container } = renderCard(makeProps({ imageUrl: '/assets/ambiance/rain.jpg' }));
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/assets/ambiance/rain.jpg');
  });

  it('shows background tuples as badges when not editing a background sound', () => {
    renderCard(
      makeProps({
        category: 'background',
        backgroundTuples: [
          ['calm', 'rain'],
          ['intense', 'battle'],
        ],
      })
    );
    expect(screen.getByText('calm, rain')).toBeTruthy();
    expect(screen.getByText('intense, battle')).toBeTruthy();
  });

  it('shows context badges when not editing a non-background sound, and none when empty', () => {
    const { rerender } = renderCard(makeProps({ contextBadges: ['rain', 'wind'] }));
    expect(screen.getByText('rain')).toBeTruthy();
    expect(screen.getByText('wind')).toBeTruthy();
    rerender(
      <MantineProvider>
        <SoundCard {...makeProps({ contextBadges: [] })} />
      </MantineProvider>
    );
    expect(screen.queryByText('rain')).toBeNull();
  });

  it('uses the BackgroundTupleEditor when editing a background sound', () => {
    const props = makeProps({
      category: 'background',
      isEditing: true,
      backgroundTuples: [['calm', 'rain']],
    });
    renderCard(props);
    // change intensity via the native select
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'intense' } });
    expect(props.onTuplesChange).toHaveBeenCalledWith([['intense', 'rain']]);
    // change the context text input
    fireEvent.change(screen.getByPlaceholderText('context'), { target: { value: 'storm' } });
    expect(props.onTuplesChange).toHaveBeenCalledWith([['calm', 'storm']]);
    // remove the tuple
    fireEvent.click(screen.getByRole('button', { name: 'Remove context' }));
    expect(props.onTuplesChange).toHaveBeenCalledWith([]);
    // add a tuple
    fireEvent.click(screen.getByRole('button', { name: /Add context/ }));
    expect(props.onTuplesChange).toHaveBeenCalledWith([
      ['calm', 'rain'],
      ['calm', ''],
    ]);
  });

  it('tuple editor: empty intensity falls back to the first option, null select value becomes empty string, other rows untouched', () => {
    const props = makeProps({
      category: 'background',
      isEditing: true,
      backgroundTuples: [
        ['', 'rain'],
        ['calm', 'forest'],
      ],
    });
    renderCard(props);
    // rendered value falls back to the first option
    const selects = screen.getAllByRole('combobox');
    expect((selects[0] as HTMLSelectElement).value).toBe('calm');
    // changing the SECOND row's intensity leaves the first row untouched
    fireEvent.change(selects[1], { target: { value: 'intense' } });
    expect(props.onTuplesChange).toHaveBeenCalledWith([
      ['', 'rain'],
      ['intense', 'forest'],
    ]);
    // changing the second row's context text
    const inputs = screen.getAllByPlaceholderText('context');
    fireEvent.change(inputs[1], { target: { value: 'battle' } });
    expect(props.onTuplesChange).toHaveBeenCalledWith([
      ['', 'rain'],
      ['calm', 'battle'],
    ]);
  });

  it('uses ContextSelector when editing a non-background sound', () => {
    const props = makeProps({ isEditing: true, category: 'ambiance', contextBadges: ['rain'] });
    renderCard(props);
    fireEvent.click(screen.getByTestId('ctx-selector'));
    expect(props.onContextsChange).toHaveBeenCalledWith(['rain', 'new-ctx']);
  });

  it('shows credit input and ambiance image upload only in admin mode', () => {
    const adminProps = makeProps({ mode: 'admin', isEditing: true, category: 'ambiance' });
    const { container, unmount } = renderCard(adminProps);
    fireEvent.change(screen.getByPlaceholderText('Credit (optional)'), {
      target: { value: 'CC-BY Alice' },
    });
    expect(adminProps.onCreditChange).toHaveBeenCalledWith('CC-BY Alice');
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    const file = new File(['img'], 'cover.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });
    expect(adminProps.onImageFileChange).toHaveBeenCalledWith(file);
    unmount();

    // soundboard in admin mode: credit input but no image upload
    const sbProps = makeProps({ mode: 'admin', isEditing: true, category: 'soundboard' });
    const sb = renderCard(sbProps);
    expect(screen.getByPlaceholderText('Credit (optional)')).toBeTruthy();
    expect(sb.container.querySelector('input[type="file"]')).toBeNull();
    sb.unmount();

    // user mode: neither credit input nor file input while editing
    const userProps = makeProps({ mode: 'user', isEditing: true });
    const user = renderCard(userProps);
    expect(screen.queryByPlaceholderText('Credit (optional)')).toBeNull();
    expect(user.container.querySelector('input[type="file"]')).toBeNull();
  });

  it('play button reflects state, is disabled without filename, and calls onPlayPause', () => {
    const props = makeProps({ sound: { ...baseSound, filename: '' } });
    const { rerender } = renderCard(props);
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    const props2 = makeProps({ isCurrent: true, isPlaying: true });
    rerender(
      <MantineProvider>
        <SoundCard {...props2} />
      </MantineProvider>
    );
    const pause = screen.getByRole('button', { name: 'Pause' });
    fireEvent.click(pause);
    expect(props2.onPlayPause).toHaveBeenCalledTimes(1);
  });

  it('play/pause button has a visible on/off contrast (filled+aria-pressed when playing)', () => {
    const { rerender } = renderCard(makeProps({ isCurrent: true, isPlaying: false }));
    const play = screen.getByRole('button', { name: 'Play' });
    expect(play).toHaveAttribute('aria-pressed', 'false');
    expect(play).toHaveAttribute('data-variant', 'subtle');

    rerender(
      <MantineProvider>
        <SoundCard {...makeProps({ isCurrent: true, isPlaying: true })} />
      </MantineProvider>
    );
    const pause = screen.getByRole('button', { name: 'Pause' });
    expect(pause).toHaveAttribute('aria-pressed', 'true');
    expect(pause).toHaveAttribute('data-variant', 'filled');
  });

  it('stop button is disabled unless current and calls onStop', () => {
    const props = makeProps({ isCurrent: false });
    const { rerender } = renderCard(props);
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
    const props2 = makeProps({ isCurrent: true });
    rerender(
      <MantineProvider>
        <SoundCard {...props2} />
      </MantineProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(props2.onStop).toHaveBeenCalledTimes(1);
  });

  it('renders sanitized credit html when the sound has a credit', () => {
    const { container } = renderCard(
      makeProps({ sound: { ...baseSound, credit: '<b>Alice</b><script>x</script>' } })
    );
    expect(container.querySelector('b')?.textContent).toBe('Alice');
    expect(container.querySelector('script')).toBeNull();
  });

  it('hides the credit block when the credit is blank', () => {
    const { container } = renderCard(makeProps({ sound: { ...baseSound, credit: '   ' } }));
    expect(container.querySelector('i, em, b')).toBeNull();
  });
});

describe('SoundCard — tuple editor edge values', () => {
  it('clearing the intensity select maps the tuple to an empty intensity string', () => {
    const props = makeProps({
      category: 'background',
      isEditing: true,
      backgroundTuples: [['calm', 'rain']],
    });
    renderCard(props);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
    expect(props.onTuplesChange).toHaveBeenCalledWith([['', 'rain']]);
  });
});
