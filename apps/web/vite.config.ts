import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  server: {
    proxy: {
      // The Worker runs on 8787 during development (apps/api/wrangler.jsonc).
      // The object form is required: the string shorthand implies
      // `changeOrigin: true`, which rewrites `Host` to the target and makes the
      // API see a different origin than the browser's `Origin` header. Keeping
      // the browser's `Host` lets the CSRF check match, exactly as it does when
      // the Worker serves the app itself.
      '/api': { target: 'http://127.0.0.1:8787' },
    },
  },
});
