/**
 * Footer tests — two-zone layout, links open the right modals, support link external.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import { AppFooter } from '../../../src/components/layout/Footer';

jest.mock('../../../src/components/modals/PrivacyModal', () => ({
  PrivacyModal: ({ opened }: { opened: boolean }) => (opened ? <div>privacy-open</div> : null),
}));
jest.mock('../../../src/components/modals/CreditsModal', () => ({
  CreditsModal: ({ opened }: { opened: boolean }) => (opened ? <div>credits-open</div> : null),
}));
jest.mock('../../../src/components/modals/AboutModal', () => ({
  AboutModal: ({ opened }: { opened: boolean }) => (opened ? <div>about-open</div> : null),
}));

function renderFooter() {
  return render(
    <MantineProvider>
      <AppFooter />
    </MantineProvider>
  );
}

describe('AppFooter', () => {
  it('renders copyright with the current year and all links', () => {
    renderFooter();
    expect(screen.getByText(`© ${new Date().getFullYear()} Le Chat Luthier`)).toBeTruthy();
    expect(screen.getByText('Privacy Policy')).toBeTruthy();
    expect(screen.getByText('Sound Credits')).toBeTruthy();
    expect(screen.getByText('About')).toBeTruthy();
    expect(screen.getByText('Support me')).toBeTruthy();
  });

  it('support link points to buymeacoffee in a new tab', () => {
    renderFooter();
    const link = screen.getByText('Support me').closest('a');
    expect(link?.getAttribute('href')).toBe('https://buymeacoffee.com/chatluthier');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
  });

  it('each link opens its modal', () => {
    renderFooter();
    fireEvent.click(screen.getByText('Privacy Policy'));
    expect(screen.getByText('privacy-open')).toBeTruthy();
    fireEvent.click(screen.getByText('Sound Credits'));
    expect(screen.getByText('credits-open')).toBeTruthy();
    fireEvent.click(screen.getByText('About'));
    expect(screen.getByText('about-open')).toBeTruthy();
  });

  describe('mobile layout', () => {
    const originalMatchMedia = window.matchMedia;

    beforeEach(() => {
      window.matchMedia = jest.fn().mockImplementation((query: string) => ({
        matches: query === '(max-width: 48em)',
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }));
    });

    afterEach(() => {
      window.matchMedia = originalMatchMedia;
    });

    it('renders all links on a single compact line', () => {
      renderFooter();
      expect(screen.getByText('Privacy Policy')).toBeInTheDocument();
      expect(screen.getByText('Sound Credits')).toBeInTheDocument();
      expect(screen.getByText('About')).toBeInTheDocument();
      expect(screen.getByText('Support me')).toBeInTheDocument();
    });
  });
});
