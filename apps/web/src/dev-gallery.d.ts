/**
 * The primitive gallery is aliased in `vite.config.ts` to the real component in
 * development and to a stub in production builds. TypeScript always sees the
 * real one.
 */
declare module '$dev-gallery' {
  import type { Component } from 'svelte';

  const component: Component;
  export default component;
}
