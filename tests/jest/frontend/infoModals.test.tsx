/**
 * Info modal tests — shared InfoModal wrapper, About/Privacy content,
 * CreditsModal data loading, category tabs, sanitization and source links.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { InfoModal } from '../../../src/components/modals/InfoModal';
import { AboutModal } from '../../../src/components/modals/AboutModal';
import { PrivacyModal } from '../../../src/components/modals/PrivacyModal';
import { CreditsModal } from '../../../src/components/modals/CreditsModal';
import { apiFetch } from '../../../src/services/api';

jest.mock('../../../src/services/api', () => ({
  apiFetch: jest.fn(),
  apiUpload: jest.fn(),
}));

const mockApiFetch = apiFetch as jest.Mock;

function renderWithMantine(ui: React.ReactElement) {
  return render(<MantineProvider>{ui}</MantineProvider>);
}

function setViewport(mobile: boolean) {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 48em)' ? mobile : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

describe('InfoModal', () => {
  it('renders nothing when closed', () => {
    renderWithMantine(
      <InfoModal opened={false} onClose={jest.fn()} title="Hidden title">
        <div>hidden body</div>
      </InfoModal>
    );
    expect(screen.queryByText('Hidden title')).toBeNull();
    expect(screen.queryByText('hidden body')).toBeNull();
  });

  it('renders title and children when opened', () => {
    renderWithMantine(
      <InfoModal opened onClose={jest.fn()} title="Visible title">
        <div>visible body</div>
      </InfoModal>
    );
    expect(screen.getByText('Visible title')).toBeTruthy();
    expect(screen.getByText('visible body')).toBeTruthy();
  });
});

describe('AboutModal', () => {
  it('renders nothing when closed', () => {
    renderWithMantine(<AboutModal opened={false} onClose={jest.fn()} />);
    expect(screen.queryByText('About Le Chat Luthier')).toBeNull();
  });

  it('renders the about sections and the support mailto link', () => {
    renderWithMantine(<AboutModal opened onClose={jest.fn()} />);
    expect(screen.getByText('About Le Chat Luthier')).toBeTruthy();
    expect(screen.getByText('Our Mission')).toBeTruthy();
    expect(screen.getByText('Features')).toBeTruthy();
    expect(screen.getByText('Credits and Licensing')).toBeTruthy();
    const mailto = screen.getByText('support@chatluthier.org').closest('a');
    expect(mailto?.getAttribute('href')).toBe('mailto:support@chatluthier.org');
  });
});

describe('PrivacyModal', () => {
  it('renders the privacy policy content when opened', () => {
    renderWithMantine(<PrivacyModal opened onClose={jest.fn()} />);
    expect(screen.getByText('Privacy Policy')).toBeTruthy();
    expect(screen.getByText('Last updated: 15/12/2026')).toBeTruthy();
    expect(screen.getByText('Information We Collect')).toBeTruthy();
    const mailto = screen.getByText('support@chatluthier.org').closest('a');
    expect(mailto?.getAttribute('href')).toBe('mailto:support@chatluthier.org');
  });
});

describe('CreditsModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApiFetch.mockImplementation((path: string) => {
      if (path === '/backgroundMusic') {
        return Promise.resolve([
          {
            name: 'Calm Theme',
            credit: '<script>alert(1)</script><b>Alice</b>',
            creditUrl: 'https://sounds.example.com/alice',
          },
          { name: 'No Credit Track' },
        ]);
      }
      if (path === '/ambianceSounds') {
        return Promise.resolve([
          { display_name: 'Rain', credit: 'Bob', creditUrl: 'https://rain.example.com/bob' },
          { credit: 'Mystery' },
        ]);
      }
      if (path === '/soundboard') {
        return Promise.resolve([
          {
            filename: 'sword.mp3',
            credit: 'Foe <i>clank</i>',
            creditUrl: 'https://sword.example.com',
          },
        ]);
      }
      return Promise.resolve([]);
    });
  });

  it('does not fetch anything while closed', () => {
    renderWithMantine(<CreditsModal opened={false} onClose={jest.fn()} />);
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it('loads credits from the three endpoints and shows the background tab by default', async () => {
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Calm Theme:')).toBeTruthy());
    expect(mockApiFetch).toHaveBeenCalledWith('/backgroundMusic');
    expect(mockApiFetch).toHaveBeenCalledWith('/ambianceSounds');
    expect(mockApiFetch).toHaveBeenCalledWith('/soundboard');
    // entries without credit are filtered out
    expect(screen.queryByText('No Credit Track:')).toBeNull();
    // credit HTML is sanitized: <b> survives, <script> is stripped
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('Alice').tagName).toBe('B');
    // source link shows the hostname
    const source = screen.getByText('sounds.example.com').closest('a');
    expect(source?.getAttribute('href')).toBe('https://sounds.example.com/alice');
    expect(source?.getAttribute('rel')).toContain('noopener');
  });

  it('switches to the ambiance tab and shows its credits', async () => {
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Calm Theme:')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /Ambiance Sounds/ }));
    expect(screen.getByText('Rain:')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
  });

  it('shows an empty-state message for categories without credits', async () => {
    mockApiFetch.mockImplementation((path: string) => {
      if (path === '/soundboard') {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    });
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('tab', { name: /Soundboard/ }));
    expect(screen.getByText('No soundboard credits to display.')).toBeTruthy();
  });

  it('shows soundboard credits (filename fallback) with sanitized html and source link on its tab', async () => {
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Calm Theme:')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /Soundboard/ }));
    expect(screen.getByText('sword.mp3:')).toBeTruthy();
    expect(screen.getByText('clank').tagName).toBe('I');
    const src = screen.getByText('sword.example.com').closest('a');
    expect(src?.getAttribute('href')).toBe('https://sword.example.com');
  });

  it('falls back to "Unknown" when a sound has no name at all, and shows ambiance source links', async () => {
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Calm Theme:')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /Ambiance Sounds/ }));
    expect(screen.getByText('Rain:')).toBeTruthy();
    expect(screen.getByText('Unknown:')).toBeTruthy(); // no name/display_name/filename
    const src = screen.getByText('rain.example.com').closest('a');
    expect(src?.getAttribute('href')).toBe('https://rain.example.com/bob');
  });

  it('stays usable when the API fails', async () => {
    mockApiFetch.mockRejectedValue(new Error('boom'));
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalled());
    expect(screen.getByText('Sound Credits')).toBeTruthy();
    expect(screen.getByText('No background music credits to display.')).toBeTruthy();
  });
});

describe('mobile viewport (max-width: 48em)', () => {
  beforeEach(() => {
    setViewport(true);
    jest.clearAllMocks();
    mockApiFetch.mockImplementation((path: string) => {
      if (path === '/backgroundMusic') {
        return Promise.resolve([
          {
            name: 'Calm Theme',
            credit: '<b>Alice</b>',
            creditUrl: 'https://sounds.example.com/alice',
          },
        ]);
      }
      if (path === '/ambianceSounds') {
        return Promise.resolve([{ display_name: 'Rain', credit: 'Bob' }]);
      }
      if (path === '/soundboard') {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    });
  });

  afterEach(() => {
    setViewport(false);
  });

  it('InfoModal renders its content full-screen on mobile', () => {
    renderWithMantine(
      <InfoModal opened onClose={jest.fn()} title="Mobile title">
        <div>mobile body</div>
      </InfoModal>
    );
    expect(screen.getByText('Mobile title')).toBeTruthy();
    expect(screen.getByText('mobile body')).toBeTruthy();
  });

  it('AboutModal and PrivacyModal render their content on mobile', () => {
    renderWithMantine(<AboutModal opened onClose={jest.fn()} />);
    expect(screen.getByText('About Le Chat Luthier')).toBeTruthy();
    renderWithMantine(<PrivacyModal opened onClose={jest.fn()} />);
    expect(screen.getByText('Privacy Policy')).toBeTruthy();
  });

  it('CreditsModal shows icon-only tabs (aria-label) and stacked credit entries on mobile', async () => {
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Calm Theme:')).toBeTruthy());
    // tab labels are hidden on mobile but remain accessible via aria-label
    expect(screen.queryByText('Background Music')).toBeNull();
    const ambianceTab = screen.getByRole('tab', { name: 'Ambiance Sounds' });
    fireEvent.click(ambianceTab);
    expect(screen.getByText('Rain:')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
    // source link still rendered without the desktop 210px indent
    fireEvent.click(screen.getByRole('tab', { name: 'Background Music' }));
    const source = screen.getByText('sounds.example.com').closest('a');
    expect(source?.getAttribute('href')).toBe('https://sounds.example.com/alice');
  });

  it('CreditsModal shows the empty state on mobile', async () => {
    renderWithMantine(<CreditsModal opened onClose={jest.fn()} />);
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('tab', { name: 'Soundboard' }));
    expect(screen.getByText('No soundboard credits to display.')).toBeTruthy();
  });
});
