import { escapeHtml, renderBaseEmail } from './base';
import type { RenderedEmail } from '../types';

export interface InviteTemplateInput {
  appName: string;
  inviterName: string;
  inviteLink: string;
  expiresAt: number;
}

export function renderInviteEmail(input: InviteTemplateInput): RenderedEmail {
  const expires = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(input.expiresAt));
  const link = escapeHtml(input.inviteLink);
  const subject = `You're invited to ${input.appName}`;

  const text = [
    `Hello,`,
    '',
    `${input.inviterName} invited you to ${input.appName}.`,
    '',
    `Accept the invitation: ${input.inviteLink}`,
    '',
    `This invitation expires on ${expires}.`,
    `If you were not expecting it, you can ignore this email.`,
  ].join('\n');

  const html = renderBaseEmail({
    appName: input.appName,
    title: `Join ${input.appName}`,
    bodyHtml: `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(input.inviterName)} invited you to ${escapeHtml(input.appName)}.</p>
<p style="margin:0 0 24px;"><a href="${link}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:15px;">Accept invitation</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#374151;">Or open this link: <br><a href="${link}" style="color:#2563eb;word-break:break-all;">${link}</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">This invitation expires on ${escapeHtml(expires)}.</p>`,
    footerHtml: `<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">If you were not expecting this invitation, you can ignore this email.</p>`,
  });

  return { subject, text, html };
}
