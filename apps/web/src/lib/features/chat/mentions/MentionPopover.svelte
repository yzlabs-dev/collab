<!--
  MentionPopover: combobox listbox for `@` autocomplete. It debounces search
  requests by 150 ms, filters every candidate through the shared validator
  rules, supports ArrowUp/ArrowDown/Enter/Escape, and announces the result
  count. The focused composer textarea owns the combobox semantics; this
  component exposes the active option id through `bind:activeId`.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import {
    allowsAllMentions,
    isMentionAllowed,
    mentionKey,
    MENTION_ITEM_TYPES,
    type ChannelKind,
    type MentionCandidateDto,
    type MentionItemType,
    type MentionSurface,
    type MentionTargetFacts,
    type MentionToken,
    type MentionValidationContext,
  } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import { CheckSquare, FileText, Flag, Megaphone, StickyNote } from 'lucide-svelte';
  import { mentionsApi } from './api';

  export interface MentionPopoverProps {
    channelId: string;
    channelKind: ChannelKind;
    memberCount: number;
    query: string;
    listId: string;
    activeId?: string;
    onselect: (token: MentionToken, label: string) => void;
    onclose?: () => void;
  }

  let {
    channelId,
    channelKind,
    memberCount,
    query,
    listId,
    activeId = $bindable(''),
    onselect,
    onclose,
  }: MentionPopoverProps = $props();

  const GROUP_LABELS: Record<MentionItemType, string> = {
    task: 'Tasks',
    milestone: 'Milestones',
    document: 'Documents',
    note: 'Notes',
  };

  interface Option {
    token: MentionToken;
    label: string;
    domId: string;
    index: number;
  }

  const TYPE_LABELS: Record<MentionItemType, string> = {
    task: 'Task',
    milestone: 'Milestone',
    document: 'Document',
    note: 'Note',
  };

  interface OptionGroup {
    key: string;
    label: string;
    options: Option[];
  }

  let users = $state<MentionCandidateDto[]>([]);
  let items = $state<MentionCandidateDto[]>([]);
  let activeIndex = $state(0);
  let searching = $state(true);
  let failed = $state(false);
  let requestToken = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSearchKey = '';

  function surfaceFor(kind: ChannelKind): MentionSurface {
    switch (kind) {
      case 'project':
        return 'project_channel';
      case 'side':
        return 'side_channel';
      case 'dm':
        return 'dm';
      default:
        return 'workspace_channel';
    }
  }

  function validationContext(
    surface: MentionSurface,
    candidates: MentionCandidateDto[],
  ): MentionValidationContext {
    const targets: Record<string, MentionTargetFacts> = {};
    for (const candidate of candidates) {
      targets[mentionKey(candidate.type, candidate.id)] =
        candidate.type === 'user'
          ? { active: true, member: true }
          : { readableByEveryMember: true };
    }
    return { surface, memberCount, targets };
  }

  onDestroy(() => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  });

  $effect(() => {
    const q = query;
    const channel = channelId;
    const surface = surfaceFor(channelKind);
    const count = memberCount;
    if (!channel) return;
    const key = `${channel}|${surface}|${count}|${q}`;
    if (key === lastSearchKey) return;
    lastSearchKey = key;

    const current = ++requestToken;
    searching = true;
    failed = false;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      try {
        const result = await mentionsApi.search({ q, channelId: channel });
        if (current !== requestToken) return;
        const context = validationContext(surface, [...result.users, ...result.items]);
        users = result.users.filter((candidate) =>
          isMentionAllowed({ type: 'user', id: candidate.id }, context),
        );
        items = result.items.filter((candidate) =>
          isMentionAllowed({ type: candidate.type, id: candidate.id }, context),
        );
        activeIndex = 0;
      } catch {
        if (current !== requestToken) return;
        users = [];
        items = [];
        failed = true;
      } finally {
        if (current === requestToken) searching = false;
      }
    }, 150);
  });

  const groups = $derived.by((): OptionGroup[] => {
    const result: OptionGroup[] = [];
    let index = 0;
    const userOptions: Option[] = [];
    for (const candidate of users) {
      userOptions.push({
        token: { type: 'user', id: candidate.id },
        label: candidate.label,
        domId: `${listId}-option-${index}`,
        index,
      });
      index += 1;
    }
    if (userOptions.length > 0) {
      result.push({ key: 'users', label: 'People', options: userOptions });
    }

    if (allowsAllMentions(surfaceFor(channelKind), memberCount)) {
      result.push({
        key: 'all',
        label: 'Everyone',
        options: [
          {
            token: { type: 'all', id: 'all' },
            label: 'all',
            domId: `${listId}-option-${index}`,
            index,
          },
        ],
      });
      index += 1;
    }

    for (const type of MENTION_ITEM_TYPES) {
      const typeOptions: Option[] = [];
      for (const candidate of items) {
        if (candidate.type !== type) continue;
        typeOptions.push({
          token: { type, id: candidate.id },
          label: candidate.label,
          domId: `${listId}-option-${index}`,
          index,
        });
        index += 1;
      }
      if (typeOptions.length > 0) {
        result.push({ key: type, label: GROUP_LABELS[type], options: typeOptions });
      }
    }
    return result;
  });

  const options = $derived(groups.flatMap((group) => group.options));

  $effect(() => {
    if (options.length === 0) {
      activeId = '';
      return;
    }
    if (activeIndex >= options.length) activeIndex = 0;
    activeId = options[activeIndex]?.domId ?? '';
  });

  function select(option: Option): void {
    onselect(option.token, option.label);
  }

  /** Handles keys while the popover is open; returns true when consumed. */
  export function handleKeydown(event: KeyboardEvent): boolean {
    if (event.key === 'Escape') {
      event.preventDefault();
      onclose?.();
      return true;
    }
    if (options.length === 0) return false;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % options.length;
      return true;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = (activeIndex - 1 + options.length) % options.length;
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      const option = options[activeIndex];
      if (!option) return false;
      event.preventDefault();
      select(option);
      return true;
    }
    return false;
  }

  const announcement = $derived(
    searching && options.length === 0
      ? 'Searching mentions'
      : failed
        ? 'Mention search failed'
        : `${options.length} mention ${options.length === 1 ? 'suggestion' : 'suggestions'}`,
  );
</script>

<div
  class="absolute bottom-full left-0 z-20 mb-1 w-72 max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-surface-raised p-1 shadow-md"
>
  <div
    id={listId}
    role="listbox"
    aria-label="Mention suggestions"
    class="max-h-64 overflow-y-auto p-0.5"
  >
    {#if groups.length === 0}
      <p class="px-2 py-1.5 text-sm text-text-muted">
        {searching ? 'Searching…' : failed ? 'Could not search mentions.' : 'No matches.'}
      </p>
    {:else}
      {#each groups as group (group.key)}
        <div role="group" aria-label={group.label}>
          <div
            class="px-2 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-text-muted"
            aria-hidden="true"
          >
            {group.label}
          </div>
          {#each group.options as option (option.domId)}
            <div
              id={option.domId}
              role="option"
              tabindex="-1"
              aria-label={`@${option.label}`}
              aria-selected={option.index === activeIndex}
              class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-text aria-selected:bg-surface-active"
              onmousedown={(event) => event.preventDefault()}
              onclick={() => select(option)}
              onkeydown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') select(option);
              }}
              onmouseenter={() => (activeIndex = option.index)}
            >
              {#if option.token.type === 'user'}
                <Avatar name={option.label} size={24} />
              {:else if option.token.type === 'all'}
                <span
                  class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-active text-text-muted"
                >
                  <Megaphone size={13} aria-hidden="true" />
                </span>
              {:else if option.token.type === 'task'}
                <span
                  class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-active text-text-muted"
                >
                  <CheckSquare size={13} aria-hidden="true" />
                </span>
              {:else if option.token.type === 'milestone'}
                <span
                  class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-active text-text-muted"
                >
                  <Flag size={13} aria-hidden="true" />
                </span>
              {:else if option.token.type === 'document'}
                <span
                  class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-active text-text-muted"
                >
                  <FileText size={13} aria-hidden="true" />
                </span>
              {:else}
                <span
                  class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-active text-text-muted"
                >
                  <StickyNote size={13} aria-hidden="true" />
                </span>
              {/if}
              <span class="min-w-0 flex-1 truncate">{option.label}</span>
              <span class="shrink-0 text-xs text-text-muted">
                {option.token.type === 'user'
                  ? 'Person'
                  : option.token.type === 'all'
                    ? 'Everyone'
                    : TYPE_LABELS[option.token.type]}
              </span>
            </div>
          {/each}
        </div>
      {/each}
    {/if}
  </div>
  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
</div>
