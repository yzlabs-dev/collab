import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => {
  // The primitive gallery ships only in dev and in the local screenshot build;
  // production swaps in a stub so the gallery code is never emitted.
  const gallery =
    command === 'serve' || process.env.VITE_UI_GALLERY === '1'
      ? './src/routes/dev/ui/Gallery.svelte'
      : './src/routes/dev/ui/Gallery.prod.svelte';

  return {
    plugins: [tailwindcss(), sveltekit()],
    resolve: {
      alias: {
        '$dev-gallery': new URL(gallery, import.meta.url).pathname,
      },
    },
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
  };
});
