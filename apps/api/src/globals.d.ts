/**
 * Build-time flag set by `wrangler.jsonc` (`define`) and `vitest.config.ts`.
 *
 * `true` in local development and tests, `false` in the production Worker
 * build. esbuild folds the `if (__TEST_SUPPORT__)` branches and drops the
 * `/__test` routes from the deployed bundle (guarded by
 * `scripts/ci/check-no-test-routes.mjs`).
 */
declare const __TEST_SUPPORT__: boolean;
