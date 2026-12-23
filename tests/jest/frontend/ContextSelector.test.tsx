/**
 * ContextSelector tests — renders the REAL component with Mantine's MultiSelect
 * replaced by a simple test control (Combobox/MultiSelect dropdowns do not open in
 * jsdom). Covers: /contexts fetch (with and without category), loading/disabled
 * state, error path, context merging (server + user + already-selected), the
 * "create new context" option, and the onChange + search-reset behavior.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';

// Mantine MultiSelect dropdown does not open under jsdom — replace it with a simple
// control that exposes search + options as plain inputs/buttons.
jest.mock('@mantine/core', () => {
  const actual = jest.requireActual('@mantine/core');
  return {
    ...actual,
    MultiSelect: (props: any) => (
      <div data-testid="multiselect">
        <label>{props.label}</label>
        <input
          aria-label="context-search"
          placeholder={props.placeholder}
          value={props.searchValue}
          disabled={props.disabled}
          onChange={(e) => props.onSearchChange(e.target.value)}
        />
        <span data-testid="nothing-found">{props.nothingFoundMessage}</span>
        <span data-testid="max-dropdown-height">{String(props.maxDropdownHeight)}</span>
        {props.data.map((d: { value: string; label: string }) => (
          <button
            key={d.value}
            type="button"
            data-testid={`option-${d.value}`}
            onClick={() => props.onChange([...props.value, d.value])}
          >
            {d.label}
          </button>
        ))}
      </div>
    ),
  };
});

import { ContextSelector } from '../../../src/components/audio/ContextSelector';

function mockFetchOk(payload: unknown) {
  (globalThis.fetch as jest.Mock).mockResolvedValue({
    ok: true,
    json: async () => payload,
  });
}

function renderSelector(props: Partial<Parameters<typeof ContextSelector>[0]> = {}) {
  const onChange = jest.fn();
  const utils = render(
    <MantineProvider>
      <ContextSelector value={[]} onChange={onChange} {...props} />
    </MantineProvider>
  );
  return { ...utils, onChange };
}

const searchInput = () => screen.getByLabelText('context-search') as HTMLInputElement;
const optionLabels = () => Array.from(screen.getAllByRole('button')).map((b) => b.textContent);

describe('ContextSelector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis.fetch as jest.Mock).mockReset();
  });

  it('fetches /contexts without a category and merges server + user + selected contexts', async () => {
    mockFetchOk({ serverContexts: ['Tavern', 'Forest'], userContexts: ['Home'] });
    renderSelector({ value: ['Custom'] });
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern', 'Forest', 'Home', 'Custom']));

    const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/contexts');
    expect(init.credentials).toBe('include');
    expect(searchInput().disabled).toBe(false);
  });

  it('passes the category as a query param when provided', async () => {
    mockFetchOk({ serverContexts: ['Tavern'], userContexts: [] });
    renderSelector({ category: 'soundboard' });
    await waitFor(() =>
      expect((globalThis.fetch as jest.Mock).mock.calls[0][0]).toBe('/contexts?category=soundboard')
    );
  });

  it('omits user contexts from the options when showUserContexts is false', async () => {
    mockFetchOk({ serverContexts: ['Tavern'], userContexts: ['Home'] });
    renderSelector({ showUserContexts: false, value: ['Custom'] });
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern', 'Custom']));
  });

  it('deduplicates contexts that appear in both server and user lists', async () => {
    mockFetchOk({ serverContexts: ['Tavern'], userContexts: ['Tavern', 'Home'] });
    renderSelector();
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern', 'Home']));
  });

  it('keeps working with empty context lists when the fetch fails', async () => {
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'server error',
    });
    renderSelector({ value: ['Custom'] });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await waitFor(() => expect(optionLabels()).toEqual(['Custom']));
    expect(searchInput().disabled).toBe(false);
  });

  it('treats a missing payload field as an empty list', async () => {
    mockFetchOk({});
    renderSelector({ value: ['Custom'] });
    await waitFor(() => expect(optionLabels()).toEqual(['Custom']));
  });

  it('disables the control while loading and re-enables after the fetch settles', async () => {
    let resolveFetch: (v: unknown) => void = () => {};
    (globalThis.fetch as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    renderSelector();
    expect(searchInput().disabled).toBe(true);

    resolveFetch({
      ok: true,
      json: async () => ({ serverContexts: ['Tavern'], userContexts: [] }),
    });
    await waitFor(() => expect(searchInput().disabled).toBe(false));
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern']));
  });

  it('offers to create a new context when the search term is unknown', async () => {
    mockFetchOk({ serverContexts: ['Tavern'], userContexts: [] });
    renderSelector();
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern']));

    fireEvent.change(searchInput(), { target: { value: 'Dungeon' } });
    expect(optionLabels()).toEqual(['Tavern', '+ Create "Dungeon"']);
    expect(screen.getByTestId('nothing-found').textContent).toBe('Type to create "Dungeon"');
  });

  it('does not offer to create a context that already exists (case-insensitive) or is selected', async () => {
    mockFetchOk({ serverContexts: ['Tavern'], userContexts: [] });
    renderSelector({ value: ['Home'] });
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern', 'Home']));

    fireEvent.change(searchInput(), { target: { value: 'tavern' } });
    expect(optionLabels()).toEqual(['Tavern', 'Home']);

    fireEvent.change(searchInput(), { target: { value: 'HOME' } });
    expect(optionLabels()).toEqual(['Tavern', 'Home']);
  });

  it('shows "No contexts found" when the search is empty', async () => {
    mockFetchOk({ serverContexts: [], userContexts: [] });
    renderSelector();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.getByTestId('nothing-found').textContent).toBe('No contexts found');
  });

  it('calls onChange with the picked value and resets the search', async () => {
    mockFetchOk({ serverContexts: ['Tavern'], userContexts: ['Home'] });
    const { onChange } = renderSelector({ value: ['Custom'] });
    await waitFor(() => expect(optionLabels()).toEqual(['Tavern', 'Home', 'Custom']));

    fireEvent.change(searchInput(), { target: { value: 'Ta' } });
    expect(searchInput().value).toBe('Ta');
    fireEvent.click(screen.getByTestId('option-Tavern'));
    expect(onChange).toHaveBeenCalledWith(['Custom', 'Tavern']);
    expect(searchInput().value).toBe(''); // search cleared after onChange
  });

  it('renders the label, placeholder and maxDropdownHeight props', async () => {
    mockFetchOk({ serverContexts: [], userContexts: [] });
    renderSelector({ placeholder: 'Pick contexts', maxDropdownHeight: 123 });
    expect(
      screen.getByText('Contexts (optional) - Describe when this sound should be used')
    ).toBeInTheDocument();
    expect(searchInput()).toHaveAttribute('placeholder', 'Pick contexts');
    expect(screen.getByTestId('max-dropdown-height').textContent).toBe('123');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
  });
});
