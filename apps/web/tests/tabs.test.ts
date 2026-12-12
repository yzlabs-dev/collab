import Tabs from '$lib/components/ui/Tabs.svelte';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

const items = [
  { value: 'one', label: 'One', content: 'First panel' },
  { value: 'two', label: 'Two', content: 'Second panel' },
];

describe('Tabs', () => {
  it('moves between tabs with arrow keys', async () => {
    const user = userEvent.setup();
    render(Tabs, { props: { items, value: 'one' } });

    screen.getByRole('tab', { name: 'One' }).focus();
    await user.keyboard('{ArrowRight}');
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Two' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(screen.getByText('Second panel')).toBeVisible();
  });

  it('has no axe violations', async () => {
    const { container } = render(Tabs, { props: { items, value: 'one' } });
    await expectNoViolations(container);
  });
});
