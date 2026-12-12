/**
 * Link policy for notes and rendered Markdown (NOTE-02): only absolute
 * `http:`, `https:` and `mailto:` targets are allowed. Relative,
 * protocol-relative, `javascript:`, `data:` and every other scheme are
 * rejected. Keeping the check in one module means the Tiptap editor, the
 * paste path and the sanitizing renderer agree.
 */
const ALLOWED_PROTOCOLS: Record<string, true> = { 'http:': true, 'https:': true, 'mailto:': true };

export function isAllowedLink(value: string | null | undefined): boolean {
  const raw = value?.trim();
  if (!raw) return false;

  // Protocol-relative URLs inherit the page scheme; they are not one of the
  // three allowed absolute forms.
  if (raw.startsWith('//')) return false;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }

  if (!ALLOWED_PROTOCOLS[url.protocol.toLowerCase()]) return false;
  if (url.protocol.toLowerCase() === 'mailto:')
    return url.pathname.length > 0 || url.href.length > 7;
  return url.hostname.length > 0;
}

/** Returns the trimmed link when allowed, otherwise `null`. */
export function normalizeLink(value: string | null | undefined): string | null {
  const raw = value?.trim();
  return raw && isAllowedLink(raw) ? raw : null;
}
