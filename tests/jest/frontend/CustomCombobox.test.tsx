/**
 * CustomCombobox component tests — rendering, dropdown, search filtering,
 * and option selection.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { CustomCombobox } from '../../../src/components/audio/CustomCombobox';

const OPTIONS = ['all', 'calm', 'dynamic', 'intense', 'combat', 'exploration'];

function renderCombobox(props: Partial<Parameters<typeof CustomCombobox>[0]> = {}) {
  const onChange = jest.fn();
  const utils = render(
    <MantineProvider>
      <CustomCombobox value="" onChange={onChange} data={OPTIONS} {...props} />
    </MantineProvider>
  );
  return { onChange, ...utils };
}

describe('CustomCombobox', () => {
  it('renders the placeholder when no value is set', () => {
    renderCombobox({ placeholder: 'Context' });
    expect(screen.getByRole('button', { name: /context/i })).toBeTruthy();
  });

  it('renders the current value on the button', () => {
    renderCombobox({ value: 'calm' });
    expect(screen.getByRole('button', { name: /calm/i })).toBeTruthy();
  });

  it('opens the dropdown and lists all options on click', () => {
    renderCombobox();
    fireEvent.click(screen.getByRole('button'));
    for (const opt of OPTIONS) {
      expect(screen.getByRole('option', { name: opt })).toBeTruthy();
    }
  });

  it('shows a search input when there are more than 5 options and filters the list', () => {
    renderCombobox();
    fireEvent.click(screen.getByRole('button'));
    const search = screen.getByPlaceholderText('Search contexts...');
    fireEvent.change(search, { target: { value: 'com' } });
    expect(screen.getByRole('option', { name: 'combat' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'calm' })).toBeNull();
  });

  it('shows an empty state when no option matches the search', () => {
    renderCombobox();
    fireEvent.click(screen.getByRole('button'));
    fireEvent.change(screen.getByPlaceholderText('Search contexts...'), {
      target: { value: 'zzzz' },
    });
    expect(screen.getByText('Nothing found...')).toBeTruthy();
  });

  it('calls onChange with the selected option', () => {
    const { onChange } = renderCombobox();
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getByRole('option', { name: 'dynamic' }));
    expect(onChange).toHaveBeenCalledWith('dynamic');
  });

  it('does not render the search input with 5 options or fewer', () => {
    renderCombobox({ data: ['a', 'b', 'c'] });
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByPlaceholderText('Search contexts...')).toBeNull();
    expect(screen.getByRole('option', { name: 'a' })).toBeTruthy();
  });
});
