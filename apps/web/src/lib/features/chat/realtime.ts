import { goto } from '$app/navigation';
import { mentionResolveCache } from '$lib/features/chat/mentions/cache.svelte';
import { channels } from '$lib/stores/channels.svelte';
import { messages } from '$lib/stores/messages.svelte';
import { ws, type WsClient } from '$lib/ws/client';

let started = false;

/**
 * Starts the singleton socket for chat routes. Idempotent, so mounting any
 * chat surface is enough. After every `ready`, missed messages are backfilled
 * before the channel list is refreshed (`docs/REALTIME_CHAT.md` §4).
 */
export function startChatRealtime(client: WsClient = ws): void {
  if (started) return;
  started = true;

  client.on('ready', () => {
    void catchUp();
  });

  client.on('channel.updated', () => {
    mentionResolveCache.clear();
  });

  client.on('sessionRevoked', () => {
    const path = `${location.pathname}${location.search}`;
    void goto(`/login?next=${encodeURIComponent(path)}`);
  });

  client.connect();
}

async function catchUp(): Promise<void> {
  await messages.backfillLoaded();
  await channels.refresh();
}
