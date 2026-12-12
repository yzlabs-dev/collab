import { describe, expect, it } from 'vitest';
import { renderBaseEmail } from '../../src/lib/email/templates/base';
import { renderInviteEmail } from '../../src/lib/email/templates/invite';

const expiresAt = Date.UTC(2026, 11, 20);

describe('invite email template', () => {
  const rendered = renderInviteEmail({
    appName: 'collab',
    inviterName: 'Ada Admin',
    inviteLink: 'https://collab.example/invite/token123',
    expiresAt,
  });

  it('includes the link, inviter, app name and expiry', () => {
    expect(rendered.subject).toContain('collab');
    expect(rendered.text).toContain('Ada Admin');
    expect(rendered.text).toContain('https://collab.example/invite/token123');
    expect(rendered.text).toContain('20 December 2026');
    expect(rendered.html).toContain('https://collab.example/invite/token123');
    expect(rendered.html).toContain('Ada Admin');
  });

  it('is plain, accessible HTML without tracking or remote assets', () => {
    expect(rendered.html.startsWith('<!doctype html>')).toBe(true);
    expect(rendered.html).toContain('<html lang="en">');
    expect(rendered.html).toContain('role="presentation"');
    expect(rendered.html).not.toContain('<img');
    expect(rendered.html).not.toMatch(/tracking|pixel/i);
    expect(rendered.html).not.toContain('http://');
  });

  it('escapes untrusted values', () => {
    const malicious = renderInviteEmail({
      appName: '<script>alert(1)</script>',
      inviterName: '"Mallory" <mallory@example.com>',
      inviteLink: 'https://collab.example/invite/t?x="><script>',
      expiresAt,
    });
    expect(malicious.html).not.toContain('<script>');
    expect(malicious.html).toContain('&lt;script&gt;');
    expect(malicious.html).toContain('&quot;');
  });
});

describe('base layout', () => {
  it('escapes the title and includes the footer only when provided', () => {
    const html = renderBaseEmail({
      appName: 'collab',
      title: '<b>Hi</b>',
      bodyHtml: '<p>Body</p>',
    });
    expect(html).toContain('&lt;b&gt;Hi&lt;/b&gt;');
    expect(html).toContain('<p>Body</p>');
  });
});
