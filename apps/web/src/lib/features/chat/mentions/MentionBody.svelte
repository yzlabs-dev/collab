<!--
  MentionBody: sanitized Markdown with mention tokens rendered as chips.
  Labels come from the batched resolve cache; unreadable items render as
  "Private item" without a link (`AUTH_AND_PERMISSIONS.md` §9). Clicking a user
  chip is inert; item chips link to the item.
-->
<script lang="ts">
  import {
    ALL_MENTION_ID,
    buildMentionToken,
    mentionTokenRegex,
    parseMentionTokens,
    type MentionResolvedDto,
    type MentionToken,
  } from '@collab/shared';
  import { renderMarkdown } from '$lib/markdown/render';
  import { cx } from '$lib/utils/classes';
  import { mentionResolveCache } from './cache.svelte';

  export interface MentionBodyProps {
    body: string;
    viewerId?: string;
    class?: string;
  }

  let { body, viewerId = '', class: className = '' }: MentionBodyProps = $props();

  let root = $state<HTMLDivElement | null>(null);
  const tokens = $derived(parseMentionTokens(body));
  const html = $derived(renderMarkdown(body));

  function tokenFromMatch(type: string | undefined, id: string | undefined): MentionToken {
    return type
      ? { type: type as MentionToken['type'], id: id ?? '' }
      : {
          type: 'all',
          id: ALL_MENTION_ID,
        };
  }

  function chipClass(token: MentionToken, accessible: boolean | undefined): string {
    const base = 'mention-chip inline-flex items-center rounded-sm px-1 font-medium no-underline';
    const tone = accessible
      ? token.type === 'user' && viewerId && token.id === viewerId
        ? 'bg-accent/15 text-accent'
        : 'bg-surface-raised text-accent'
      : 'text-text-muted italic';
    return cx(base, tone);
  }

  function decorate(
    container: HTMLElement,
    resolveItem: (token: MentionToken) => MentionResolvedDto | undefined,
  ): void {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest('a')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      },
    });
    const textNodes: Text[] = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);

    const pattern = mentionTokenRegex();
    for (const node of textNodes) {
      const text = node.nodeValue ?? '';
      pattern.lastIndex = 0;
      if (!pattern.test(text)) continue;
      pattern.lastIndex = 0;

      const fragment = document.createDocumentFragment();
      let cursor = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > cursor) {
          fragment.append(document.createTextNode(text.slice(cursor, match.index)));
        }
        const token = tokenFromMatch(match[1], match[2]);
        const item = resolveItem(token);
        const accessible = item?.accessible;
        const chip = item?.url ? document.createElement('a') : document.createElement('span');
        chip.className = chipClass(token, accessible);
        chip.dataset.mentionType = token.type;
        if (accessible) {
          const label = item?.label ?? token.type;
          chip.textContent = `@${label}`;
          if (item?.url && chip instanceof HTMLAnchorElement) {
            chip.href = item.url;
            chip.setAttribute('aria-label', `Mention: ${label}`);
          }
        } else if (item) {
          chip.textContent = 'Private item';
          chip.setAttribute('aria-label', 'Private item, not accessible to you');
        } else {
          chip.textContent = buildMentionToken(token.type, token.id);
          chip.setAttribute('aria-label', `${token.type} mention, loading`);
        }
        fragment.append(chip);
        cursor = match.index + match[0].length;
      }
      if (cursor < text.length) fragment.append(document.createTextNode(text.slice(cursor)));
      node.replaceWith(fragment);
    }
  }

  $effect(() => {
    const markup = html;
    const list = tokens;
    if (!root) return;
    mentionResolveCache.ensure(list);
    const resolveItem = (token: MentionToken): MentionResolvedDto | undefined =>
      mentionResolveCache.get(token.type, token.id);
    for (const token of list) resolveItem(token);
    // eslint-disable-next-line svelte/no-dom-manipulating -- decorate sanitized Markdown with chips
    root.innerHTML = markup;
    decorate(root, resolveItem);
  });
</script>

{#if html}
  <div bind:this={root} class={cx('markdown-body mention-body', className)}></div>
{/if}
