import { SvelteSet } from 'svelte/reactivity';

/**
 * Tracks unsent composer text and editor changes so an update reload never
 * silently discards work. Components register a stable key while editing.
 */
class UnsavedDrafts {
  #keys = new SvelteSet<string>();

  get hasDrafts(): boolean {
    return this.#keys.size > 0;
  }

  set(key: string, dirty: boolean): void {
    if (dirty) this.#keys.add(key);
    else this.#keys.delete(key);
  }

  clear(key: string): void {
    this.#keys.delete(key);
  }
}

export const unsavedDrafts = new UnsavedDrafts();
