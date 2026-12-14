import type { Snippet } from 'svelte';

/**
 * Page-owned top-bar chrome. Chat and notes set the mobile title, back target
 * and optional action buttons; the shell merges them with route data.
 */
class ShellChrome {
  title = $state<string | null>(null);
  backHref = $state<string | null>(null);
  actions = $state<Snippet | null>(null);
  immersive = $state(false);

  set(chrome: {
    title?: string | null;
    backHref?: string | null;
    actions?: Snippet | null;
    immersive?: boolean;
  }): void {
    if ('title' in chrome) this.title = chrome.title ?? null;
    if ('backHref' in chrome) this.backHref = chrome.backHref ?? null;
    if ('actions' in chrome) this.actions = chrome.actions ?? null;
    if ('immersive' in chrome) this.immersive = chrome.immersive ?? false;
  }

  reset(): void {
    this.title = null;
    this.backHref = null;
    this.actions = null;
    this.immersive = false;
  }
}

export const shellChrome = new ShellChrome();
