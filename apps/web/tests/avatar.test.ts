import Avatar from '$lib/components/ui/Avatar.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('Avatar', () => {
  it('exposes the name and falls back to initials', () => {
    render(Avatar, { props: { name: 'Ada Lovelace' } });

    const avatar = screen.getByRole('img', { name: 'Ada Lovelace' });
    expect(avatar).toHaveTextContent('AL');
  });

  it('renders a decorative image when a source exists', () => {
    render(Avatar, { props: { name: 'Ada', src: 'https://example.com/ada.png' } });
    expect(screen.getByRole('img', { name: 'Ada' }).querySelector('img')).toHaveAttribute(
      'alt',
      '',
    );
  });

  it('has no axe violations', async () => {
    const { container } = render(Avatar, { props: { name: 'Ada Lovelace' } });
    await expectNoViolations(container);
  });
});
