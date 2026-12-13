import { expect, type APIRequestContext, type BrowserContext } from '@playwright/test';

export const E2E_ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:8787';

/** CSRF headers for browser-originated writes made through the API. */
export const CSRF_HEADERS = {
  origin: E2E_ORIGIN,
  'x-requested-with': 'collab',
};

export interface RecordedEmail {
  at: number;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface StubIdentity {
  sub?: string;
  email: string;
  name?: string;
}

/**
 * Chooses the Google account the in-Worker OAuth stub returns. The server
 * records it in a cookie; the stub reads it on `/authorize`.
 */
export async function setOAuthIdentity(
  context: BrowserContext,
  identity: StubIdentity,
): Promise<void> {
  const value = Buffer.from(
    JSON.stringify({
      sub: identity.sub ?? `stub-${identity.email}`,
      email: identity.email,
      name: identity.name ?? identity.email.split('@')[0],
    }),
  )
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

  await context.addCookies([
    {
      name: '__test_oauth',
      value,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
}

/** Emails captured by the dev email provider (`/api/v1/__test/emails`). */
export async function readEmails(request: APIRequestContext): Promise<RecordedEmail[]> {
  const response = await request.get(`${E2E_ORIGIN}/api/v1/__test/emails`);
  expect(response.status(), await response.text()).toBe(200);
  const body = (await response.json()) as { emails: RecordedEmail[] };
  return body.emails;
}

/** Waits for one email to `to` and returns it. */
export async function waitForEmail(
  request: APIRequestContext,
  to: string,
  timeoutMs = 20_000,
): Promise<RecordedEmail> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const email = (await readEmails(request)).find((candidate) => candidate.to === to);
    if (email) return email;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email arrived for ${to} within ${timeoutMs}ms`);
}

/** Extracts the invite link from a recorded invite email. */
export function inviteLinkFrom(email: RecordedEmail): string {
  const match = /https?:\/\/[^\s"'<>]+\/invite\/[A-Za-z0-9_-]+/.exec(
    `${email.text}\n${email.html}`,
  );
  expect(match, 'invite email contains a link').not.toBeNull();
  return match![0].replaceAll('&amp;', '&');
}

/** Runs the Worker cron handlers with a chosen clock (dev/test only). */
export async function runCron(
  request: APIRequestContext,
  options: { cron?: string; now?: number } = {},
): Promise<void> {
  const response = await request.post(`${E2E_ORIGIN}/api/v1/__test/cron`, {
    headers: CSRF_HEADERS,
    data: options,
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Clears recorded side effects between journeys. */
export async function clearTestState(request: APIRequestContext): Promise<void> {
  await request.delete(`${E2E_ORIGIN}/api/v1/__test/emails`, { headers: CSRF_HEADERS });
  await request.delete(`${E2E_ORIGIN}/api/v1/__test/push`, { headers: CSRF_HEADERS });
}
