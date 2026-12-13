import type { EmailMessage, EmailProvider, SentEmail } from './types';
import type { AppConfig, Env } from '../../env';
import { recordEmail } from '../../test-support/record';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export class ResendEmailProvider implements EmailProvider {
  constructor(private readonly apiKey: string) {}

  async send(message: EmailMessage): Promise<SentEmail> {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: message.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`Resend request failed with status ${response.status}`);
    }

    const body = (await response.json()) as { id?: unknown };
    if (typeof body.id !== 'string' || body.id.length === 0) {
      throw new Error('Resend response did not include a message id');
    }
    return { providerMessageId: body.id };
  }
}

/** Test double. Keeps every message in memory and supports scripted failures. */
export class FakeEmailProvider implements EmailProvider {
  readonly messages: EmailMessage[] = [];
  readonly failures: Error[] = [];
  private sequence = 0;

  failNext(error: Error): void {
    this.failures.push(error);
  }

  async send(message: EmailMessage): Promise<SentEmail> {
    const failure = this.failures.shift();
    if (failure) {
      throw failure;
    }
    this.messages.push(message);
    this.sequence += 1;
    return { providerMessageId: `fake_${this.sequence}` };
  }
}

/**
 * Local fallback. Never prints bodies, so invite links are not logged.
 *
 * When it has KV access it also records the message under `/__test/emails`,
 * which is how E2E reads the invite link without a mail server.
 */
export class ConsoleEmailProvider implements EmailProvider {
  constructor(private readonly env?: Env) {}

  async send(message: EmailMessage): Promise<SentEmail> {
    if (this.env) {
      await recordEmail(this.env, message);
    }
    console.log(
      JSON.stringify({
        level: 'info',
        event: 'email_console',
        to: message.to,
        subject: message.subject,
      }),
    );
    return { providerMessageId: `console_${Date.now()}` };
  }
}

/**
 * The only place a provider is chosen. Production without a key fails loudly
 * instead of silently dropping invitations.
 */
export function createEmailProvider(env: Env, config: AppConfig): EmailProvider {
  if (env.RESEND_API_KEY) {
    return new ResendEmailProvider(env.RESEND_API_KEY);
  }
  if (config.ENVIRONMENT === 'production') {
    throw new Error('RESEND_API_KEY is required to send email in production');
  }
  return new ConsoleEmailProvider(env);
}
