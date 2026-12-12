import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('ProgressBar', () => {
  it('exposes the value and visible percent', async () => {
    const { container } = render(ProgressBar, {
      props: { value: 42, label: 'Project progress' },
    });
    const bar = screen.getByRole('progressbar', { name: 'Project progress' });
    expect(bar).toHaveAttribute('value', '42');
    expect(screen.getByText('42%')).toBeVisible();
    await expectNoViolations(container);
  });

  it('clamps values into 0–100', () => {
    render(ProgressBar, { props: { value: 150, label: 'Over' } });
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '100');
    expect(screen.getByText('100%')).toBeVisible();
  });
});
