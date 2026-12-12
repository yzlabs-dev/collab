import { createRawSnippet } from 'svelte';

/** Raw markup snippet for component tests. Test-only input, never user data. */
export function snippet(markup: string) {
  return createRawSnippet(() => ({ render: () => markup }));
}
