import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  server: {
    proxy: {
      // The Worker runs on 8787 during development (apps/api/wrangler.jsonc).
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
