<script lang="ts">
  import {
    AtSign,
    Bell,
    CalendarDays,
    FileText,
    Flag,
    FolderKanban,
    Mail,
    MessageSquare,
    SquareCheckBig,
    StickyNote,
    UserCog,
    Users,
  } from 'lucide-svelte';

  interface Props {
    type: string;
    size?: number;
  }

  let { type, size = 16 }: Props = $props();
</script>

<span
  class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-surface-raised text-text-muted"
>
  {#if type === 'project' || type.startsWith('project.')}
    <FolderKanban {size} aria-hidden="true" />
  {:else if type.startsWith('task.')}
    <SquareCheckBig {size} aria-hidden="true" />
  {:else if type.startsWith('milestone.')}
    <Flag {size} aria-hidden="true" />
  {:else if type.startsWith('note.')}
    <StickyNote {size} aria-hidden="true" />
  {:else if type.startsWith('document.')}
    <FileText {size} aria-hidden="true" />
  {:else if type.startsWith('event.')}
    <CalendarDays {size} aria-hidden="true" />
  {:else if type.startsWith('channel.')}
    <MessageSquare {size} aria-hidden="true" />
  {:else if type.startsWith('invite.')}
    <Mail {size} aria-hidden="true" />
  {:else if type.startsWith('user.')}
    <UserCog {size} aria-hidden="true" />
  {:else if type.startsWith('message.') || type === 'dm.message'}
    <AtSign {size} aria-hidden="true" />
  {:else if type.startsWith('reminder.')}
    <Bell {size} aria-hidden="true" />
  {:else}
    <Users {size} aria-hidden="true" />
  {/if}
</span>
