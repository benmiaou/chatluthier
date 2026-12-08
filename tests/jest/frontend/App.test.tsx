/**
 * App test — the root route renders Home inside AppLayout.
 */

import { render, screen } from '@testing-library/react';
import App from '../../../src/App';

jest.mock('../../../src/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="app-layout">{children}</div>
  ),
}));
jest.mock('../../../src/pages/Home', () => ({
  Home: () => <div data-testid="home-page" />,
}));

describe('App', () => {
  it('renders the Home page inside the AppLayout at /', () => {
    render(<App />);
    expect(screen.getByTestId('app-layout')).toBeTruthy();
    expect(screen.getByTestId('home-page')).toBeTruthy();
  });
});
