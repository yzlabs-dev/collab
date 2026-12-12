/** Safe, single-line error text for `email_log.error`. */
export function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, ' ').trim().slice(0, 500) || 'Unknown error';
}

/** Removes secrets (invite tokens) if a provider echoes them back. */
export function redactSecrets(value: string, secrets: (string | undefined)[]): string {
  let redacted = value;
  for (const secret of secrets) {
    if (secret) {
      redacted = redacted.replaceAll(secret, '[redacted]');
    }
  }
  return redacted;
}
