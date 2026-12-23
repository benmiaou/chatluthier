/**
 * AuthButtons tests — REAL rendering inside MantineProvider.
 *
 * The AuthContext module is mocked with a controllable `mockAuth` object;
 * global.fetch is mocked for the only direct API call the component makes
 * (POST /check-pseudo-available, debounced 500ms after typing a pseudo).
 *
 * Covered flows: signed-out rendering (Login / Sign Up buttons), login modal
 * (open, fill, remember-me, submit success/failure, Enter keys, forgot-password
 * link, close), register modal (pseudo availability check incl. Checking... /
 * available / taken / fetch-failure fallback, all validation branches, submit
 * success/failure, Enter key), password reset two-step flow (empty pseudo,
 * secret-question fetch success + Error/non-Error failures, answer/password
 * validations, submit success/failure), signed-in rendering (avatar with/without
 * picture, null userName, menu + Sign out).
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MantineProvider } from '@mantine/core';
import { AuthButtons } from '../../../src/components/auth/AuthButtons';
import { handleError } from '../../../src/utils/logger';

jest.mock('../../../src/utils/logger', () => ({ handleError: jest.fn() }));

interface MockAuth {
  isSignedIn: boolean;
  userId: string | null;
  userName: string | null;
  userPicture: string | null;
  isAdmin: boolean;
  token: string | null;
  signOut: jest.Mock;
  loginWithPseudo: jest.Mock;
  registerWithPseudo: jest.Mock;
  getSecretQuestion: jest.Mock;
  requestPasswordReset: jest.Mock;
}

let mockAuth: MockAuth;

jest.mock('../../../src/contexts/AuthContext', () => ({
  useAuthContext: () => mockAuth,
}));

const mockHandleError = handleError as jest.Mock;
const mockFetch = globalThis.fetch as jest.Mock;

function freshAuth(overrides: Partial<MockAuth> = {}): MockAuth {
  return {
    isSignedIn: false,
    userId: null,
    userName: null,
    userPicture: null,
    isAdmin: false,
    token: null,
    signOut: jest.fn().mockResolvedValue(undefined),
    loginWithPseudo: jest.fn().mockResolvedValue(undefined),
    registerWithPseudo: jest.fn().mockResolvedValue(undefined),
    getSecretQuestion: jest.fn().mockResolvedValue({ secretQuestion: "First pet's name?" }),
    requestPasswordReset: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function okJson(data: unknown) {
  const text = JSON.stringify(data);
  return Promise.resolve({
    ok: true,
    status: 200,
    text: async () => text,
    json: async () => JSON.parse(text),
  });
}

function renderButtons() {
  return render(
    <MantineProvider>
      <AuthButtons />
    </MantineProvider>
  );
}

/** Open the login modal and return its dialog element. */
async function openLoginModal() {
  fireEvent.click(screen.getByRole('button', { name: 'Login' }));
  return (await screen.findByRole('dialog')) as HTMLElement;
}

/** Open the register modal and return its dialog element. */
async function openRegisterModal() {
  fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
  return (await screen.findByRole('dialog')) as HTMLElement;
}

/** From the login modal, follow "Forgot password?" into reset step 1. */
async function openResetStep1() {
  const loginDialog = await openLoginModal();
  fireEvent.click(within(loginDialog).getByText('Forgot password?'));
  await screen.findByRole('button', { name: 'Continue' });
  return waitForSingleDialog();
}

/** Click the Mantine modal close (X) button belonging to this dialog. */
function clickModalClose(dialog: HTMLElement) {
  const root = dialog.closest('.mantine-Modal-root') as HTMLElement;
  const btn = root.querySelector('button[class*="close"], button[class*="Close"]') as HTMLElement;
  fireEvent.click(btn);
}

async function waitForSingleDialog() {
  await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1), { timeout: 3000 });
  return screen.getByRole('dialog') as HTMLElement;
}

/** Wait until reset step 2 is the only open dialog (its button is unique). */
async function waitForStep2() {
  await screen.findByRole('button', { name: 'Reset Password' }, undefined, { timeout: 3000 });
  return waitForSingleDialog();
}

async function waitForNoDialog() {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
}

function pseudoCheckCalls() {
  return mockFetch.mock.calls.filter((c) => c[0] === '/check-pseudo-available');
}

async function waitForPseudoCheck(pseudo: string) {
  await waitFor(() => expect(pseudoCheckCalls().length).toBeGreaterThan(0), { timeout: 3000 });
  const [, options] = pseudoCheckCalls()[0] as [string, RequestInit];
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body as string)).toEqual({ pseudo });
}

describe('AuthButtons', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth = freshAuth();
    mockFetch
      .mockReset()
      .mockImplementation((url: string) =>
        String(url) === '/check-pseudo-available'
          ? okJson({ available: true })
          : Promise.reject(new Error(`unexpected fetch ${url}`))
      );
  });

  // ─── signed-out rendering ───────────────────────────────────────────────────

  describe('signed-out rendering', () => {
    it('renders Login and Sign Up buttons with all modals closed', () => {
      renderButtons();
      expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign Up' })).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  // ─── login modal ────────────────────────────────────────────────────────────

  describe('login modal', () => {
    it('opens on Login click and submits pseudo/password/rememberMe, then closes and clears fields', async () => {
      renderButtons();
      const dialog = await openLoginModal();
      expect(dialog.querySelector('.mantine-Modal-title')).toHaveTextContent('Login');

      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'alice' } });
      fireEvent.change(within(dialog).getByLabelText(/^Password/), { target: { value: 'pw123' } });
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Remember me' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Login' }));

      await waitFor(() =>
        expect(mockAuth.loginWithPseudo).toHaveBeenCalledWith('alice', 'pw123', true)
      );
      await waitForNoDialog();
      expect(mockHandleError).not.toHaveBeenCalled();

      // fields were cleared: reopening shows empty inputs
      const dialog2 = await openLoginModal();
      expect((within(dialog2).getByLabelText(/^Pseudo/) as HTMLInputElement).value).toBe('');
      expect((within(dialog2).getByLabelText(/^Password/) as HTMLInputElement).value).toBe('');
    });

    it('defaults rememberMe to false when the checkbox is untouched', async () => {
      renderButtons();
      const dialog = await openLoginModal();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'bob' } });
      fireEvent.change(within(dialog).getByLabelText(/^Password/), { target: { value: 'pw' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Login' }));
      await waitFor(() =>
        expect(mockAuth.loginWithPseudo).toHaveBeenCalledWith('bob', 'pw', false)
      );
    });

    it('shows a generic error and keeps the modal open when login fails', async () => {
      const failure = new Error('API /login failed (401): bad credentials');
      mockAuth.loginWithPseudo.mockRejectedValue(failure);
      renderButtons();
      const dialog = await openLoginModal();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'alice' } });
      fireEvent.change(within(dialog).getByLabelText(/^Password/), { target: { value: 'wrong' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Login' }));

      expect(await within(dialog).findByText('Incorrect login or password')).toBeInTheDocument();
      expect(mockHandleError).toHaveBeenCalledWith(failure, 'AuthButtons.handleLogin');
      expect(screen.getByRole('dialog')).toBeInTheDocument(); // still open
    });

    it('submits on Enter inside the pseudo input, the password input and the modal itself', async () => {
      mockAuth.loginWithPseudo.mockRejectedValue(new Error('bad')); // keep modal open
      renderButtons();
      const dialog = await openLoginModal();
      const pseudoInput = within(dialog).getByLabelText(/^Pseudo/);
      const passwordInput = within(dialog).getByLabelText(/^Password/);
      fireEvent.change(pseudoInput, { target: { value: 'a' } });
      fireEvent.change(passwordInput, { target: { value: 'b' } });

      // Enter on an input also bubbles to the modal's own onKeyDown -> 2 calls each
      fireEvent.keyDown(pseudoInput, { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.loginWithPseudo.mock.calls.length).toBeGreaterThanOrEqual(2)
      );

      fireEvent.keyDown(passwordInput, { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.loginWithPseudo.mock.calls.length).toBeGreaterThanOrEqual(4)
      );

      fireEvent.keyDown(dialog, { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.loginWithPseudo.mock.calls.length).toBeGreaterThanOrEqual(5)
      );
      expect(mockAuth.loginWithPseudo).toHaveBeenLastCalledWith('a', 'b', false);
    });

    it('ignores non-Enter keys on the inputs and the modal', async () => {
      renderButtons();
      const dialog = await openLoginModal();
      fireEvent.keyDown(within(dialog).getByLabelText(/^Pseudo/), { key: 'a' });
      fireEvent.keyDown(within(dialog).getByLabelText(/^Password/), { key: 'Tab' });
      fireEvent.keyDown(dialog, { key: 'a' });
      await new Promise((r) => setTimeout(r, 50));
      expect(mockAuth.loginWithPseudo).not.toHaveBeenCalled();
    });

    it('closes via the X button and clears the error (onClose)', async () => {
      mockAuth.loginWithPseudo.mockRejectedValue(new Error('nope'));
      renderButtons();
      const dialog = await openLoginModal();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'x' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Login' }));
      expect(await within(dialog).findByText('Incorrect login or password')).toBeInTheDocument();

      clickModalClose(dialog);
      await waitForNoDialog();

      // reopening shows no leftover error
      const dialog2 = await openLoginModal();
      expect(within(dialog2).queryByText('Incorrect login or password')).toBeNull();
    });

    it('"Forgot password?" closes the login modal and opens reset step 1', async () => {
      renderButtons();
      const dialog = await openLoginModal();
      fireEvent.click(within(dialog).getByText('Forgot password?'));
      expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument();
      await waitFor(() =>
        expect(within(screen.getByRole('dialog')).queryByText('Forgot password?')).toBeNull()
      );
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(mockAuth.loginWithPseudo).not.toHaveBeenCalled();
    });
  });

  // ─── register modal ─────────────────────────────────────────────────────────

  describe('register modal', () => {
    async function fillRegisterForm({
      pseudo = 'newbie',
      password = 'abcdefgh',
      confirm = 'abcdefgh',
      question = "First pet's name?",
      answer = 'Cat',
    } = {}) {
      const dialog = await openRegisterModal();
      if (pseudo !== null) {
        fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: pseudo } });
      }
      fireEvent.change(within(dialog).getByLabelText(/^Password/), { target: { value: password } });
      fireEvent.change(within(dialog).getByLabelText(/Confirm Password/), {
        target: { value: confirm },
      });
      fireEvent.change(within(dialog).getByLabelText(/Secret Question/), {
        target: { value: question },
      });
      fireEvent.change(within(dialog).getByLabelText(/Secret Answer/), {
        target: { value: answer },
      });
      return dialog;
    }

    it('checks pseudo availability after the debounce and shows ✓ Available', async () => {
      renderButtons();
      const dialog = await openRegisterModal();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'newbie' } });
      await waitForPseudoCheck('newbie');
      expect(await screen.findByText('✓ Available')).toBeInTheDocument();
    });

    it('shows "Checking..." while the availability request is in flight', async () => {
      mockFetch.mockImplementation((url: string) =>
        String(url) === '/check-pseudo-available'
          ? new Promise(() => {}) // never resolves
          : Promise.reject(new Error(`unexpected fetch ${url}`))
      );
      renderButtons();
      const dialog = await openRegisterModal();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'slow' } });
      expect(
        await screen.findByText('Checking...', undefined, { timeout: 3000 })
      ).toBeInTheDocument();
    });

    it('assumes the pseudo is available when the availability endpoint fails', async () => {
      mockFetch.mockImplementation((url: string) =>
        String(url) === '/check-pseudo-available'
          ? Promise.resolve({ ok: false, status: 500, text: async () => 'boom' })
          : Promise.reject(new Error(`unexpected fetch ${url}`))
      );
      renderButtons();
      const dialog = await openRegisterModal();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'dev' } });
      await waitForPseudoCheck('dev');
      expect(await screen.findByText('✓ Available')).toBeInTheDocument();
    });

    it('shows "Pseudo already taken" inline and blocks submit when availability is false', async () => {
      mockFetch.mockImplementation((url: string) =>
        String(url) === '/check-pseudo-available'
          ? okJson({ available: false })
          : Promise.reject(new Error(`unexpected fetch ${url}`))
      );
      renderButtons();
      const dialog = await fillRegisterForm({ pseudo: 'taken' });
      await waitForPseudoCheck('taken');
      expect(await within(dialog).findByText('Pseudo already taken')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Up' }));
      expect(await within(dialog).findByText('Pseudo is already taken')).toBeInTheDocument();
      expect(mockAuth.registerWithPseudo).not.toHaveBeenCalled();
    });

    it('rejects a password shorter than 8 characters', async () => {
      renderButtons();
      const dialog = await fillRegisterForm({ password: 'abc', confirm: 'abc' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Up' }));
      expect(
        (await within(dialog).findAllByText('Password must be at least 8 characters')).length
      ).toBeGreaterThan(0);
      expect(mockAuth.registerWithPseudo).not.toHaveBeenCalled();
    });

    it('rejects mismatched passwords', async () => {
      renderButtons();
      const dialog = await fillRegisterForm({ password: 'abcdefgh', confirm: 'abcdefgi' });
      // inline error on the confirm input
      expect(await within(dialog).findByText('Passwords do not match')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Up' }));
      expect((await within(dialog).findAllByText('Passwords do not match')).length).toBeGreaterThan(
        0
      );
      expect(mockAuth.registerWithPseudo).not.toHaveBeenCalled();
    });

    it('requires a secret question and answer', async () => {
      renderButtons();
      const dialog = await fillRegisterForm({ question: '', answer: '' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Up' }));
      expect(
        await within(dialog).findByText('Secret question and answer are required')
      ).toBeInTheDocument();
      expect(mockAuth.registerWithPseudo).not.toHaveBeenCalled();
    });

    it('registers successfully, closes the modal and clears the form', async () => {
      renderButtons();
      const dialog = await fillRegisterForm({});
      await waitForPseudoCheck('newbie');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Up' }));

      await waitFor(() =>
        expect(mockAuth.registerWithPseudo).toHaveBeenCalledWith(
          'newbie',
          'abcdefgh',
          "First pet's name?",
          'Cat',
          ''
        )
      );
      await waitForNoDialog();

      const dialog2 = await openRegisterModal();
      expect((within(dialog2).getByLabelText(/^Pseudo/) as HTMLInputElement).value).toBe('');
      expect((within(dialog2).getByLabelText(/^Password/) as HTMLInputElement).value).toBe('');
      expect((within(dialog2).getByLabelText(/Confirm Password/) as HTMLInputElement).value).toBe(
        ''
      );
      expect((within(dialog2).getByLabelText(/Secret Question/) as HTMLInputElement).value).toBe(
        ''
      );
      expect((within(dialog2).getByLabelText(/Secret Answer/) as HTMLInputElement).value).toBe('');
    });

    it('shows "Registration failed" when registerWithPseudo rejects', async () => {
      const failure = new Error('Pseudo already taken');
      mockAuth.registerWithPseudo.mockRejectedValue(failure);
      renderButtons();
      const dialog = await fillRegisterForm({});
      await waitForPseudoCheck('newbie');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign Up' }));

      expect(await within(dialog).findByText('Registration failed')).toBeInTheDocument();
      expect(mockHandleError).toHaveBeenCalledWith(failure, 'AuthButtons.handleRegister');
      expect(screen.getByRole('dialog')).toBeInTheDocument(); // still open
    });

    it('submits on Enter inside a register input', async () => {
      renderButtons();
      const dialog = await fillRegisterForm({});
      fireEvent.keyDown(within(dialog).getByLabelText(/Secret Answer/), { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.registerWithPseudo).toHaveBeenCalledWith(
          'newbie',
          'abcdefgh',
          "First pet's name?",
          'Cat',
          ''
        )
      );
    });

    it('closes the register modal via the X button', async () => {
      renderButtons();
      const dialog = await openRegisterModal();
      clickModalClose(dialog);
      await waitForNoDialog();
    });

    it('ignores non-Enter keys on every register input and the modal', async () => {
      renderButtons();
      const dialog = await openRegisterModal();
      const inputs = [
        within(dialog).getByLabelText(/^Pseudo/),
        within(dialog).getByLabelText(/^Password/),
        within(dialog).getByLabelText(/Confirm Password/),
        within(dialog).getByLabelText(/Secret Question/),
        within(dialog).getByLabelText(/Secret Answer/),
        dialog,
      ];
      for (const input of inputs) {
        fireEvent.keyDown(input, { key: 'x' });
      }
      await new Promise((r) => setTimeout(r, 50));
      expect(mockAuth.registerWithPseudo).not.toHaveBeenCalled();
    });

    it('submits on Enter from every register input (pseudo, password, confirm, question)', async () => {
      mockAuth.registerWithPseudo.mockRejectedValue(new Error('taken')); // keep modal open
      renderButtons();
      const dialog = await fillRegisterForm({});
      const inputs = [
        within(dialog).getByLabelText(/^Pseudo/),
        within(dialog).getByLabelText(/^Password/),
        within(dialog).getByLabelText(/Confirm Password/),
        within(dialog).getByLabelText(/Secret Question/),
      ];
      let expected = 0;
      for (const input of inputs) {
        fireEvent.keyDown(input, { key: 'Enter' });
        expected += 2; // input handler + bubbling modal handler
        const target = expected;
        const calls = mockAuth.registerWithPseudo.mock.calls;
        await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(target));
      }
      expect(mockAuth.registerWithPseudo).toHaveBeenLastCalledWith(
        'newbie',
        'abcdefgh',
        "First pet's name?",
        'Cat',
        ''
      );
    });
  });

  // ─── password reset (two-step) ──────────────────────────────────────────────

  describe('password reset flow', () => {
    it('requires a pseudo before fetching the secret question', async () => {
      renderButtons();
      const dialog = await openResetStep1();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
      expect(await within(dialog).findByText('Please enter your pseudo')).toBeInTheDocument();
      expect(mockAuth.getSecretQuestion).not.toHaveBeenCalled();
    });

    it('fetches the secret question, closes step 1 and opens step 2 showing it', async () => {
      renderButtons();
      const dialog = await openResetStep1();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'alice' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

      await waitFor(() => expect(mockAuth.getSecretQuestion).toHaveBeenCalledWith('alice'));
      const step2 = await waitForStep2();
      expect(await within(step2).findByText(/First pet/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull());
    });

    it('shows the Error message when getSecretQuestion rejects with an Error', async () => {
      mockAuth.getSecretQuestion.mockRejectedValue(new Error('Unknown pseudo'));
      renderButtons();
      const dialog = await openResetStep1();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'ghost' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
      expect(await within(dialog).findByText('Unknown pseudo')).toBeInTheDocument();
    });

    it('falls back to a generic message when getSecretQuestion rejects with a non-Error', async () => {
      mockAuth.getSecretQuestion.mockRejectedValue('boom');
      renderButtons();
      const dialog = await openResetStep1();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'ghost' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
      expect(
        await within(dialog).findByText('Failed to retrieve secret question')
      ).toBeInTheDocument();
    });

    it('step 1 submits on Enter inside the pseudo input', async () => {
      renderButtons();
      const dialog = await openResetStep1();
      const pseudoInput = within(dialog).getByLabelText(/^Pseudo/);
      fireEvent.change(pseudoInput, { target: { value: 'alice' } });
      fireEvent.keyDown(pseudoInput, { key: 'Enter' });
      await waitFor(() => expect(mockAuth.getSecretQuestion).toHaveBeenCalledWith('alice'));
    });

    async function openResetStep2() {
      const dialog = await openResetStep1();
      fireEvent.change(within(dialog).getByLabelText(/^Pseudo/), { target: { value: 'alice' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
      const step2 = await waitForStep2();
      expect(await within(step2).findByText(/First pet/)).toBeInTheDocument();
      return step2;
    }

    it('step 2 requires the secret answer', async () => {
      renderButtons();
      const dialog = await openResetStep2();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Password' }));
      expect(
        await within(dialog).findByText('Please enter your secret answer')
      ).toBeInTheDocument();
      expect(mockAuth.requestPasswordReset).not.toHaveBeenCalled();
    });

    it('step 2 rejects mismatched new passwords, then too-short ones', async () => {
      renderButtons();
      const dialog = await openResetStep2();
      fireEvent.change(within(dialog).getByLabelText(/Secret Answer/), {
        target: { value: 'Cat' },
      });
      fireEvent.change(within(dialog).getByLabelText(/^New Password/), {
        target: { value: 'abcdef' },
      });
      fireEvent.change(within(dialog).getByLabelText(/Confirm New Password/), {
        target: { value: 'abcdeg' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Password' }));
      expect(await within(dialog).findByText('Passwords do not match')).toBeInTheDocument();

      fireEvent.change(within(dialog).getByLabelText(/Confirm New Password/), {
        target: { value: 'abc' },
      });
      fireEvent.change(within(dialog).getByLabelText(/^New Password/), {
        target: { value: 'abc' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Password' }));
      expect(
        await within(dialog).findByText('Password must be at least 8 characters')
      ).toBeInTheDocument();
      expect(mockAuth.requestPasswordReset).not.toHaveBeenCalled();
    });

    it('step 2 submits the reset and closes + clears the form on success', async () => {
      renderButtons();
      const dialog = await openResetStep2();
      fireEvent.change(within(dialog).getByLabelText(/Secret Answer/), {
        target: { value: 'Cat' },
      });
      fireEvent.change(within(dialog).getByLabelText(/^New Password/), {
        target: { value: 'newpw1aa' },
      });
      fireEvent.change(within(dialog).getByLabelText(/Confirm New Password/), {
        target: { value: 'newpw1aa' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Password' }));

      await waitFor(() =>
        expect(mockAuth.requestPasswordReset).toHaveBeenCalledWith('alice', 'Cat', 'newpw1aa')
      );
      await waitForNoDialog();
    });

    it('step 2 shows the Error message / generic fallback when the reset fails', async () => {
      mockAuth.requestPasswordReset.mockRejectedValueOnce(new Error('Wrong answer'));
      renderButtons();
      const dialog = await openResetStep2();
      fireEvent.change(within(dialog).getByLabelText(/Secret Answer/), {
        target: { value: 'Cat' },
      });
      fireEvent.change(within(dialog).getByLabelText(/^New Password/), {
        target: { value: 'newpw1aa' },
      });
      fireEvent.change(within(dialog).getByLabelText(/Confirm New Password/), {
        target: { value: 'newpw1aa' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Password' }));
      expect(await within(dialog).findByText('Wrong answer')).toBeInTheDocument();

      mockAuth.requestPasswordReset.mockRejectedValueOnce('kaboom');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Password' }));
      expect(await within(dialog).findByText('Password reset failed')).toBeInTheDocument();
    });

    it('step 2 submits on Enter inside an input', async () => {
      renderButtons();
      const dialog = await openResetStep2();
      const answerInput = within(dialog).getByLabelText(/Secret Answer/);
      fireEvent.change(answerInput, { target: { value: 'Cat' } });
      fireEvent.change(within(dialog).getByLabelText(/^New Password/), {
        target: { value: 'newpw1aa' },
      });
      fireEvent.change(within(dialog).getByLabelText(/Confirm New Password/), {
        target: { value: 'newpw1aa' },
      });
      fireEvent.keyDown(answerInput, { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.requestPasswordReset).toHaveBeenCalledWith('alice', 'Cat', 'newpw1aa')
      );
    });

    it('step 2 submits on Enter inside the new-password and confirm inputs', async () => {
      mockAuth.requestPasswordReset.mockRejectedValue(new Error('nope')); // keep modal open
      renderButtons();
      const dialog = await openResetStep2();
      fireEvent.change(within(dialog).getByLabelText(/Secret Answer/), {
        target: { value: 'Cat' },
      });
      const newPw = within(dialog).getByLabelText(/^New Password/);
      const confirmPw = within(dialog).getByLabelText(/Confirm New Password/);
      fireEvent.change(newPw, { target: { value: 'newpw1aa' } });
      fireEvent.change(confirmPw, { target: { value: 'newpw1aa' } });

      fireEvent.keyDown(newPw, { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.requestPasswordReset).toHaveBeenCalledWith('alice', 'Cat', 'newpw1aa')
      );
      fireEvent.keyDown(confirmPw, { key: 'Enter' });
      await waitFor(() =>
        expect(mockAuth.requestPasswordReset.mock.calls.length).toBeGreaterThanOrEqual(3)
      );
    });

    it('ignores non-Enter keys in both reset steps', async () => {
      renderButtons();
      const step1 = await openResetStep1();
      fireEvent.keyDown(within(step1).getByLabelText(/^Pseudo/), { key: 'x' });
      fireEvent.keyDown(step1, { key: 'x' });
      await new Promise((r) => setTimeout(r, 50));
      expect(mockAuth.getSecretQuestion).not.toHaveBeenCalled();

      fireEvent.change(within(step1).getByLabelText(/^Pseudo/), { target: { value: 'alice' } });
      fireEvent.click(within(step1).getByRole('button', { name: 'Continue' }));
      const step2 = await waitForStep2();
      const inputs = [
        within(step2).getByLabelText(/Secret Answer/),
        within(step2).getByLabelText(/^New Password/),
        within(step2).getByLabelText(/Confirm New Password/),
        step2,
      ];
      for (const input of inputs) {
        fireEvent.keyDown(input, { key: 'x' });
      }
      await new Promise((r) => setTimeout(r, 50));
      expect(mockAuth.requestPasswordReset).not.toHaveBeenCalled();
    });

    it('closes reset step 1 via the X button (onClose clears error)', async () => {
      renderButtons();
      const dialog = await openResetStep1();
      // produce an error first so onClose's setError('') is exercised
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
      expect(await within(dialog).findByText('Please enter your pseudo')).toBeInTheDocument();
      clickModalClose(dialog);
      await waitForNoDialog();
    });

    it('closes reset step 2 via the X button', async () => {
      renderButtons();
      const dialog = await openResetStep2();
      clickModalClose(dialog);
      await waitForNoDialog();
    });
  });

  // ─── signed-in rendering ────────────────────────────────────────────────────

  describe('signed-in rendering', () => {
    it('shows avatar with picture + userName, and Sign out in the menu calls signOut', async () => {
      mockAuth = freshAuth({
        isSignedIn: true,
        userId: 'u1',
        userName: 'Alice',
        userPicture: 'http://img.example/p.png',
        isAdmin: true,
      });
      renderButtons();
      expect(screen.queryByRole('button', { name: 'Login' })).toBeNull();
      const img = screen.getByRole('img');
      expect(img).toHaveAttribute('src', 'http://img.example/p.png');
      fireEvent.click(screen.getByText('Alice'));
      const item = await screen.findByRole('menuitem', { name: /sign out/i });
      fireEvent.click(item);
      expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
    });

    it('shows the first letter of the pseudo when there is no picture', async () => {
      mockAuth = freshAuth({ isSignedIn: true, userId: 'u2', userName: 'Bob' });
      renderButtons();
      expect(screen.queryByRole('img')).toBeNull();
      expect(screen.getByText('B')).toBeInTheDocument();
      expect(screen.getByText('Bob')).toBeInTheDocument();
    });

    it('renders an empty avatar when userName is null and the menu still works', async () => {
      mockAuth = freshAuth({ isSignedIn: true, userId: 'u3', userName: null, userPicture: null });
      renderButtons();
      expect(screen.queryByRole('img')).toBeNull();
      // open the menu via the avatar container (the only clickable group)
      const target = document.querySelector('.mantine-Avatar-root') as HTMLElement;
      fireEvent.click(target);
      const item = await screen.findByRole('menuitem', { name: /sign out/i });
      fireEvent.click(item);
      expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
    });
  });

  describe('honeypot field', () => {
    it('tracks the hidden email input used to trap bots', async () => {
      renderButtons();
      await openRegisterModal();

      const honeypot = document.querySelector('input[aria-hidden="true"]') as HTMLInputElement;
      expect(honeypot).toBeInTheDocument();
      fireEvent.change(honeypot, { target: { value: 'bot@example.com' } });
      expect(honeypot.value).toBe('bot@example.com');
    });
  });
});
