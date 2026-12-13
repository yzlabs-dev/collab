// See https://svelte.dev/docs/kit/types#app
declare global {
  /**
   * Build-time flag from the API Worker's `wrangler.jsonc`/`vitest.config.ts`.
   * `svelte-check` follows `AppType` into `apps/api/src`, so the ambient
   * declaration has to be visible here too.
   */
  const __TEST_SUPPORT__: boolean;

  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface Platform {}
  }
}

export {};
