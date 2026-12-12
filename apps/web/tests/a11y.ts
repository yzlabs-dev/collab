import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Runs axe against a container. Colour contrast is checked by the token
 * choices, not jsdom: axe cannot compute it without a layout engine.
 */
export async function expectNoViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: false },
      'landmark-one-main': { enabled: false },
      'page-has-heading-one': { enabled: false },
    },
  });

  expect(
    results.violations.map((violation) => ({
      id: violation.id,
      nodes: violation.nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}
