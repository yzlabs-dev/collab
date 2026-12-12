import Skeleton from '$lib/components/ui/Skeleton.svelte';
import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(Skeleton, { props: { class: 'h-4 w-32' } });
    const skeleton = container.firstElementChild;
    expect(skeleton).toHaveAttribute('aria-hidden', 'true');
    expect(skeleton).toHaveClass('h-4');
  });

  it('has no axe violations', async () => {
    const { container } = render(Skeleton, { props: {} });
    await expectNoViolations(container);
  });
});
