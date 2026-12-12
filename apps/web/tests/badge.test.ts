import Badge from '$lib/components/ui/Badge.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

describe('Badge', () => {
  it('renders its label', () => {
    render(Badge, { props: { tone: 'success', children: snippet('Done') } });
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(Badge, {
      props: { tone: 'warning', children: snippet('In review') },
    });
    await expectNoViolations(container);
  });
});
