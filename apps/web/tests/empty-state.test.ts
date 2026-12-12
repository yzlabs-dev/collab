import EmptyState from '$lib/components/ui/EmptyState.svelte';
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { expectNoViolations } from './a11y';
import { snippet } from './snippet';

describe('EmptyState', () => {
  it('renders title, description and action', () => {
    render(EmptyState, {
      props: {
        title: 'No projects yet',
        description: 'Create one to get started.',
        action: snippet('<button>New project</button>'),
      },
    });

    expect(screen.getByRole('heading', { name: 'No projects yet' })).toBeInTheDocument();
    expect(screen.getByText('Create one to get started.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New project' })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(EmptyState, {
      props: { title: 'Nothing here', description: 'Come back later.' },
    });
    await expectNoViolations(container);
  });
});
