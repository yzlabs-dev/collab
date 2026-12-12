import type { MentionResolvedDto, MentionToken } from '@collab/shared';
import { mentionKey } from '@collab/shared';
import { SvelteMap } from 'svelte/reactivity';
import { mentionsApi } from './api';

const MAX_BATCH = 100;

/**
 * Batched, cached mention label resolution. Every mounted chip asks for the
 * tokens it needs; requests are coalesced into batches of at most 100 and
 * results are shared by all chips. `clear()` is the documented invalidation
 * hook for `channel.updated` and item rename events.
 */
export class MentionResolveCache {
  #entries = new SvelteMap<string, MentionResolvedDto>();
  #pending = new SvelteMap<string, MentionToken>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #flushing = false;

  get(type: MentionToken['type'], id: string): MentionResolvedDto | undefined {
    return this.#entries.get(mentionKey(type, id));
  }

  ensure(tokens: readonly MentionToken[]): void {
    let added = false;
    for (const token of tokens) {
      const key = mentionKey(token.type, token.id);
      if (this.#entries.has(key) || this.#pending.has(key)) continue;
      this.#pending.set(key, token);
      added = true;
    }
    if (added) this.#schedule();
  }

  clear(): void {
    this.#entries.clear();
    this.#pending.clear();
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  #schedule(): void {
    if (this.#timer !== null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#flush();
    }, 0);
  }

  async #flush(): Promise<void> {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      while (this.#pending.size > 0) {
        const batch: [string, MentionToken][] = [];
        for (const entry of this.#pending) {
          batch.push(entry);
          if (batch.length === MAX_BATCH) break;
        }
        try {
          const resolved = await mentionsApi.resolve(batch.map(([, token]) => token));
          for (const item of resolved) {
            this.#entries.set(mentionKey(item.type, item.id), item);
          }
        } catch {
          // Leave the tokens unresolved: chips fall back to plain token text
          // rather than claiming an item is private when resolution failed.
        } finally {
          for (const [key] of batch) this.#pending.delete(key);
        }
      }
    } finally {
      this.#flushing = false;
      if (this.#pending.size > 0) this.#schedule();
    }
  }
}

export const mentionResolveCache = new MentionResolveCache();

/** Test helper: drops all cached and pending resolutions. */
export function clearMentionResolveCache(): void {
  mentionResolveCache.clear();
}
