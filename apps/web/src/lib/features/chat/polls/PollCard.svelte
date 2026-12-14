<!--
  PollCard: live visible votes. Single-choice polls use a radio group and
  multi-choice polls a checkbox group, so keyboard users change votes with the
  native controls. Counts and percentages are rendered as text next to the
  bars; the totals line is a polite live region for updates.
-->
<script lang="ts">
  import type { PollDto } from '@collab/shared';
  import { cx } from '$lib/utils/classes';

  export interface PollCardProps {
    poll: PollDto;
    viewerId: string;
    viewerIsAdmin?: boolean;
    onvote: (optionIds: string[]) => Promise<void> | void;
    onclear: () => Promise<void> | void;
    onclose: () => Promise<void> | void;
  }

  let { poll, viewerId, viewerIsAdmin = false, onvote, onclear, onclose }: PollCardProps = $props();

  let busy = $state(false);
  let error = $state('');

  const total = $derived(poll.options.reduce((sum, option) => sum + option.count, 0));
  const selected = $derived(
    poll.options
      .filter((option) => option.voters.some((voter) => voter.id === viewerId))
      .map((option) => option.id),
  );
  const canClose = $derived(!poll.closed && (poll.createdBy === viewerId || viewerIsAdmin));

  function percent(count: number): number {
    return total === 0 ? 0 : Math.round((count / total) * 100);
  }

  async function submit(optionIds: string[]): Promise<void> {
    if (busy || poll.closed) return;
    busy = true;
    error = '';
    try {
      await onvote(optionIds);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not record your vote.';
    } finally {
      busy = false;
    }
  }

  function toggle(optionId: string, checked: boolean): void {
    if (poll.multiChoice) {
      const next = checked
        ? selected.includes(optionId)
          ? selected
          : [...selected, optionId]
        : selected.filter((id) => id !== optionId);
      void submit(next);
      return;
    }
    if (checked) void submit([optionId]);
  }

  async function clear(): Promise<void> {
    if (busy || poll.closed) return;
    busy = true;
    error = '';
    try {
      await onclear();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not clear your vote.';
    } finally {
      busy = false;
    }
  }

  async function close(): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await onclose();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not close the poll.';
    } finally {
      busy = false;
    }
  }

  function closeWhen(): string {
    if (poll.closedAt !== null) return 'Closed';
    if (poll.closesAt === null) return 'No closing time';
    return `Closes ${new Date(poll.closesAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })}`;
  }
</script>

<div class="mt-1 max-w-md rounded-lg bg-surface-raised p-3" data-poll-id={poll.id}>
  <div class="flex flex-wrap items-start justify-between gap-2">
    <p class="text-sm font-semibold text-text">{poll.question}</p>
    <span
      class={cx(
        'rounded-full px-2 py-0.5 text-xs',
        poll.closed ? 'bg-surface-active text-text-muted' : 'bg-accent-soft text-text',
      )}
    >
      {poll.closed ? 'Closed' : poll.multiChoice ? 'Multi-choice' : 'Single choice'}
    </span>
  </div>

  <p class="mt-1 text-xs text-text-muted" aria-live="polite">
    {total}
    {total === 1 ? 'vote' : 'votes'} · {closeWhen()}
  </p>

  <fieldset class="mt-2 space-y-0.5" disabled={busy || poll.closed}>
    <legend class="sr-only">Your vote on {poll.question}</legend>
    {#each poll.options as option (option.id)}
      <div class="rounded-md px-1.5 py-1 hover:bg-surface-hover">
        <label class="flex cursor-pointer items-center gap-2 text-sm text-text">
          <input
            type={poll.multiChoice ? 'checkbox' : 'radio'}
            name={`poll-${poll.id}`}
            value={option.id}
            checked={selected.includes(option.id)}
            disabled={busy || poll.closed}
            onchange={(event) =>
              toggle(option.id, (event.currentTarget as HTMLInputElement).checked)}
          />
          <span class="min-w-0 flex-1">{option.label}</span>
          <span class="shrink-0 text-xs tabular-nums text-text-muted">
            {percent(option.count)}%
          </span>
        </label>
        <div
          class="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-active"
          role="progressbar"
          aria-label={`${option.label}: ${option.count} of ${total} votes`}
          aria-valuemin="0"
          aria-valuemax={total}
          aria-valuenow={option.count}
        >
          <div
            class="h-full rounded-full bg-accent"
            style={`width: ${percent(option.count)}%`}
          ></div>
        </div>
        <div
          class="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-xs text-text-muted"
        >
          <span>
            {option.count}
            {option.count === 1 ? 'vote' : 'votes'} · {percent(option.count)}%
          </span>
          {#if option.voters.length > 0}
            <details>
              <summary class="cursor-pointer text-text-subtle">
                Voters ({option.voters.length})
              </summary>
              <ul class="mt-1 space-y-0.5">
                {#each option.voters as voter (voter.id)}
                  <li>{voter.name}</li>
                {/each}
              </ul>
            </details>
          {/if}
        </div>
      </div>
    {/each}
  </fieldset>

  <div class="mt-2 flex flex-wrap gap-1">
    {#if !poll.closed && selected.length > 0}
      <button
        type="button"
        class="h-7 rounded-md px-2 text-xs text-text-muted hover:bg-surface-hover hover:text-text"
        disabled={busy}
        onclick={() => void clear()}
      >
        Clear my vote
      </button>
    {/if}
    {#if canClose}
      <button
        type="button"
        class="h-7 rounded-md px-2 text-xs text-text-muted hover:bg-surface-hover hover:text-text"
        disabled={busy}
        onclick={() => void close()}
      >
        Close poll
      </button>
    {/if}
  </div>

  {#if error}
    <p role="alert" class="mt-1 text-sm text-danger">{error}</p>
  {/if}
</div>
