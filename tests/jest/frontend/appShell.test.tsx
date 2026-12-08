/**
 * AppLayout / theme tests — shell renders header, children and footer; theme object.
 */

import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { AppLayout } from '../../../src/components/layout/AppLayout';
import { theme } from '../../../src/theme';

jest.mock('../../../src/components/layout/Header', () => ({
  AppHeader: () => <div data-testid="app-header" />,
}));
jest.mock('../../../src/components/layout/Footer', () => ({
  AppFooter: () => <div data-testid="app-footer" />,
}));

describe('AppLayout', () => {
  it('renders header, children and footer', () => {
    render(
      <MantineProvider>
        <AppLayout>
          <div data-testid="child-content" />
        </AppLayout>
      </MantineProvider>
    );
    expect(screen.getByTestId('app-header')).toBeTruthy();
    expect(screen.getByTestId('child-content')).toBeTruthy();
    expect(screen.getByTestId('app-footer')).toBeTruthy();
  });
});

describe('theme', () => {
  it('uses the maroon primary color with the custom palettes and component defaults', () => {
    expect(theme.primaryColor).toBe('maroon');
    expect(theme.colors?.maroon?.[5]).toBe('#923A3A');
    expect(theme.colors?.dark?.[7]).toBe('#222222');
    expect(theme.components?.Button?.defaultProps).toMatchObject({ color: 'maroon.5' });
    expect(theme.components?.Slider?.defaultProps).toMatchObject({ color: 'maroon' });
  });
});
