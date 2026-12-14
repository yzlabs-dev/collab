<!--
  CommandPreview: inline usage, example and validation summary shown while the
  composer holds a slash command. Parsing is the same shared function the
  server runs, with the browser timezone for relative dates.
-->
<script lang="ts">
  import type { CommandDefinition, CommandParseContext } from '@collab/shared';
  import { browserTimeZone } from './input';

  export interface CommandPreviewProps {
    command: CommandDefinition<unknown> | undefined;
    name: string;
    rawArgs: string;
    available: boolean;
  }

  let { command, name, rawArgs, available }: CommandPreviewProps = $props();

  const parsed = $derived.by(() => {
    if (!command || !available || rawArgs.trim().length === 0) return null;
    const context: CommandParseContext = {
      now: Date.now(),
      timeZone: browserTimeZone(),
    };
    return command.parseArgs(rawArgs, context);
  });

  const summary = $derived.by((): string => {
    if (!command) return '';
    if (!available) return `/${name} is not available in this conversation.`;
    if (!parsed) return '';
    if (!parsed.ok) return parsed.message;
    return command.preview?.(parsed.args) ?? 'Arguments look good.';
  });
</script>

<div
  class="mb-1 flex min-w-0 items-center gap-2 rounded-md bg-surface px-2.5 py-1.5 text-xs"
  aria-live="polite"
>
  {#if !command}
    <p role="alert" class="truncate text-danger">
      Unknown command /{name}. Type / to pick one from the list.
    </p>
  {:else}
    <span class="shrink-0 font-mono text-text-muted">{command.usage}</span>
    {#if !available}
      <p role="alert" class="truncate text-danger">{summary}</p>
    {:else if rawArgs.trim().length === 0}
      <p class="truncate text-text-muted">
        {command.description}{#if command.examples[0]}
          <span class="font-mono"> · {command.examples[0]}</span>
        {/if}
      </p>
    {:else if parsed && !parsed.ok}
      <p role="alert" class="truncate text-danger">{summary}</p>
    {:else if parsed?.ok}
      <p class="truncate text-accent-fg">{summary}</p>
    {/if}
  {/if}
</div>
