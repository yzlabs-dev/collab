import LoginPage from '../src/routes/login/+page.svelte';
import InvitePage from '../src/routes/invite/[token]/+page.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('login page', () => {
  it('shows the generic no_access message and starts Google sign-in', async () => {
    const { container } = render(LoginPage, {
      props: { data: { error: 'no_access', next: null } },
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      "This account doesn't have access. Ask an admin for an invite.",
    );
    expect(screen.getByRole('heading', { name: /sign in to collab/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute(
      'href',
      '/api/v1/auth/google/start',
    );
    await expectNoViolations(container);
  });

  it('passes a validated return path to the OAuth start endpoint', () => {
    render(LoginPage, { props: { data: { error: null, next: '/projects/abc?tab=board' } } });
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute(
      'href',
      `/api/v1/auth/google/start?next=${encodeURIComponent('/projects/abc?tab=board')}`,
    );
  });

  it('maps oauth_failed to a friendly message', () => {
    render(LoginPage, { props: { data: { error: 'oauth_failed', next: null } } });
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be completed/i);
  });

  it('has no axe violations without an error', async () => {
    const { container } = render(LoginPage, { props: { data: { error: null, next: null } } });
    await expectNoViolations(container);
  });
});

describe('invite page', () => {
  const validData = {
    token: 'invite-token-abc',
    valid: true,
    maskedEmail: 'i***@example.com',
    invitedByName: 'Ada Admin',
    error: null,
  };

  it('shows the inviter, masked email and a Google link carrying the token', async () => {
    const { container } = render(InvitePage, { props: { data: validData } });

    expect(screen.getByRole('heading', { name: /join collab/i })).toBeInTheDocument();
    expect(screen.getByText(/Ada Admin invited you/)).toBeInTheDocument();
    expect(screen.getByText(/i\*\*\*@example.com/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute(
      'href',
      '/api/v1/auth/google/start?invite=invite-token-abc',
    );
    await expectNoViolations(container);
  });

  it('shows a generic invalid message with no Google link', async () => {
    const { container } = render(InvitePage, {
      props: {
        data: { ...validData, valid: false, maskedEmail: null, invitedByName: null, error: null },
      },
    });

    expect(screen.getByRole('heading', { name: /invite unavailable/i })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid or has expired/i);
    expect(screen.queryByRole('link', { name: /continue with google/i })).toBeNull();
    await expectNoViolations(container);
  });

  it('explains an email mismatch without hiding the invite', async () => {
    const { container } = render(InvitePage, {
      props: { data: { ...validData, error: 'email_mismatch' } },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/doesn't match this invitation/i);
    expect(screen.getByRole('alert')).toHaveTextContent(/i\*\*\*@example.com/);
    expect(screen.getByRole('link', { name: /continue with google/i })).toBeInTheDocument();
    await expectNoViolations(container);
  });
});
