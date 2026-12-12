<!--
  TaskMoveMenu: keyboard-accessible alternative to dragging.
  Keyboard: menu button, arrows, Enter; announces the chosen move through the caller.
  Usage: <TaskMoveMenu task={task} lastIdByStatus={lastIds} onmove={move} />
-->
<script lang="ts">
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import { STATUS_LABELS, STATUS_ORDER } from './labels';
  import type { TaskDto, TaskStatus } from '@collab/shared';

  export interface TaskMoveMenuProps {
    task: TaskDto;
    lastIdByStatus: Record<TaskStatus, string | null>;
    disabled?: boolean;
    onmove: (status: TaskStatus, afterId: string | null) => void;
  }

  let { task, lastIdByStatus, disabled = false, onmove }: TaskMoveMenuProps = $props();

  const items = $derived(
    STATUS_ORDER.flatMap((status) => [
      {
        label: `${STATUS_LABELS[status]} — top`,
        onSelect: () => onmove(status, null),
        disabled,
      },
      {
        label: `${STATUS_LABELS[status]} — bottom`,
        onSelect: () => onmove(status, lastIdByStatus[status] ?? null),
        disabled,
      },
    ]),
  );
</script>

<DropdownMenu
    label="Move to…"
    triggerLabel={`Move to… ${task.title}`}
    {items}
  />
