import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/.output/**',
      '**/.svelte-kit/**',
      '**/.wrangler/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '**/node_modules/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The admin rail link uses a plain path; its sibling links still use resolve().
    files: ['apps/web/src/routes/(app)/+layout.svelte'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }],
    },
  },
  {
    // Activity entity links are in-app paths resolved by the API for the viewer.
    files: ['apps/web/src/lib/features/activity/**'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }],
    },
  },
  {
    // Primitive `href` props are caller-supplied (resolved pages or absolute URLs).
    files: ['apps/web/src/lib/components/ui/**'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }],
    },
  },
  {
    // Search builds item links from API DTOs and query strings at runtime.
    files: ['apps/web/src/lib/features/search/**', 'apps/web/src/routes/(app)/search/**'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreGoto: true, ignoreLinks: true }],
    },
  },
  {
    // Chat links are built from channel DTOs; attachment links are API endpoints.
    files: ['apps/web/src/lib/features/chat/**'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreGoto: true, ignoreLinks: true }],
    },
  },
  {
    // Note links append the selected `?folder=` query to resolve() output.
    files: ['apps/web/src/lib/features/notes/**'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }],
    },
  },
  {
    // OAuth endpoints are not app routes; these pages still resolve internal links.
    files: ['apps/web/src/routes/login/**', 'apps/web/src/routes/invite/**'],
    rules: {
      'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }],
    },
  },
  {
    files: ['**/*.svelte.ts'],
    languageOptions: {
      parser: tseslint.parser,
    },
  },
  {
    files: ['**/*.svelte'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
      },
    },
  },
);
