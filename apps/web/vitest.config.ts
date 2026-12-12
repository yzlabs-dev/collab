import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  resolve: {
    alias: {
      $lib: new URL('./src/lib', import.meta.url).pathname,
      '$app/paths': new URL('./tests/stubs/app-paths.ts', import.meta.url).pathname,
      '$app/state': new URL('./tests/stubs/app-state.ts', import.meta.url).pathname,
      '$app/navigation': new URL('./tests/stubs/app-navigation.ts', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    css: false,
  },
});
