import { escapeHtml, renderBaseEmail } from './base';
import type { RenderedEmail } from '../types';

/** Notification settings deep link (`docs/FRONTEND_DESIGN.md` §3). */
export const NOTIFICATION_SETTINGS_PATH = '/settings/notifications';

export interface CriticalDigestItem {
  title: string;
  body: string;
  /** In-app deep-link path from the notification row. */
  url: string;
}

export interface CriticalDigestTemplateInput {
  appName: string;
  /** Absolute application origin, without a trailing slash. */
  appOrigin: string;
  items: CriticalDigestItem[];
  /** Notifications covered by this digest but not listed (cap is 10). */
  overflowCount: number;
}

/** Subjects are single-line: strip CR/LF from server-authored titles. */
function subjectTitle(value: string): string {
  return (
    value
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Important notification'
  );
}

function originBase(appOrigin: string): string {
  return appOrigin.replace(/\/+$/, '');
}

/**
 * Critical-notification digest (`NOTIFICATIONS_AND_EVENTS.md` §6.4). Renders
 * only the title/body/deep link already carried by push; no tracking, no
 * remote assets and no invite token can reach this template.
 */
export function renderCriticalDigestEmail(input: CriticalDigestTemplateInput): RenderedEmail {
  const appName = subjectTitle(input.appName);
  const base = originBase(input.appOrigin);
  const single = input.items.length === 1 && input.overflowCount === 0;
  const total = input.items.length + input.overflowCount;
  const subject = single
    ? `[${appName}] ${subjectTitle(input.items[0]!.title)}`
    : `[${appName}] ${total} important notifications waiting`;

  const settingsUrl = `${base}${NOTIFICATION_SETTINGS_PATH}`;
  const noun = total === 1 ? 'notification' : 'notifications';

  const textLines = [`You have ${total} important ${noun} waiting.`, ''];
  input.items.forEach((item, index) => {
    textLines.push(`${index + 1}. ${subjectTitle(item.title)}`);
    const body = item.body.trim();
    if (body) textLines.push(`   ${body}`);
    textLines.push(`   Open: ${base}${item.url}`, '');
  });
  if (input.overflowCount > 0) {
    textLines.push(
      `And ${input.overflowCount} more ${
        input.overflowCount === 1 ? 'notification' : 'notifications'
      } waiting in ${appName}.`,
      '',
    );
  }
  textLines.push(`Manage notification emails: ${settingsUrl}`);

  const itemsHtml = input.items
    .map((item) => {
      const link = escapeHtml(`${base}${item.url}`);
      const body = item.body.trim();
      return `<div style="margin:0 0 20px;">
<p style="margin:0 0 4px;font-size:15px;line-height:1.4;font-weight:600;"><a href="${link}" style="color:#111827;text-decoration:none;">${escapeHtml(
        subjectTitle(item.title),
      )}</a></p>
${
  body
    ? `<p style="margin:0;font-size:14px;line-height:1.5;color:#374151;">${escapeHtml(body)}</p>`
    : ''
}
<p style="margin:4px 0 0;font-size:13px;line-height:1.5;"><a href="${link}" style="color:#2563eb;">Open notification</a></p>
</div>`;
    })
    .join('');

  const overflowHtml =
    input.overflowCount > 0
      ? `<p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#374151;">And ${input.overflowCount} more ${
          input.overflowCount === 1 ? 'notification is' : 'notifications are'
        } waiting in ${escapeHtml(appName)}.</p>`
      : '';

  const html = renderBaseEmail({
    appName,
    title: single
      ? subjectTitle(input.items[0]!.title)
      : `${total} important notifications waiting`,
    bodyHtml: `<p style="margin:0 0 20px;font-size:15px;line-height:1.5;">Here ${total === 1 ? 'is' : 'are'} the ${noun} that still need your attention.</p>
${itemsHtml}${overflowHtml}`,
    footerHtml: `<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">You receive this email because a critical notification was not read. <a href="${escapeHtml(
      settingsUrl,
    )}" style="color:#2563eb;">Manage notification emails</a>.</p>`,
  });

  return { subject, text: textLines.join('\n'), html };
}
