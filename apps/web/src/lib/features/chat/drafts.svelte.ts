const STORAGE_KEY = 'chat.drafts';

function readDrafts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const drafts: Record<string, string> = {};
    for (const [channelId, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.length > 0) drafts[channelId] = value;
    }
    return drafts;
  } catch {
    return {};
  }
}

/** Per-channel composer drafts, persisted so a reload does not lose them. */
class DraftStore {
  drafts = $state<Record<string, string>>(readDrafts());

  get(channelId: string): string {
    return this.drafts[channelId] ?? '';
  }

  set(channelId: string, text: string): void {
    const next = { ...this.drafts };
    if (text.length > 0) next[channelId] = text;
    else delete next[channelId];
    this.drafts = next;
    this.#persist(next);
  }

  clear(channelId: string): void {
    this.set(channelId, '');
  }

  #persist(drafts: Record<string, string>): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      // Storage can be unavailable (private mode); drafts still work in-memory.
    }
  }
}

export const chatDrafts = new DraftStore();
