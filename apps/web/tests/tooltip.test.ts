import Tooltip from '$lib/components/ui/Tooltip.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

const props = {
  content: 'Search all work',
  open: true,
  trigger: snippet('Search'),
};

describe('Tooltip', () => {
  it('shows its content when open', async () => {
    render(Tooltip, { props });
    expect(await screen.findByText('Search all work')).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(Tooltip, { props });
    await screen.findByText('Search all work');
    await expectNoViolations(container.parentElement ?? container);
  });
});
