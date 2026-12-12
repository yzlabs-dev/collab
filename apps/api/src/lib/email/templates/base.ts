export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface BaseEmailInput {
  appName: string;
  title: string;
  bodyHtml: string;
  footerHtml?: string;
}

/**
 * Shared, table-based email layout. Inline styles only, no images, no tracking
 * pixels, and a plain-text alternative is supplied by each template.
 */
export function renderBaseEmail(input: BaseEmailInput): string {
  const title = escapeHtml(input.title);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
</head>
<body style="margin:0;padding:24px;background:#f5f6f8;color:#111827;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:24px;">
<tr><td>
<p style="margin:0 0 16px;font-size:14px;color:#6b7280;">${escapeHtml(input.appName)}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">${title}</h1>
${input.bodyHtml}
${input.footerHtml ?? ''}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
