<!--
  TaskCard: board card. The whole card opens the task; a dedicated handle starts a drag.
  Keyboard: the title link opens the task; the Move menu moves it without dragging.
  Usage: <TaskCard task={task} ... />
-->
<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import TaskMoveMenu from './TaskMoveMenu.svelte';
  import { formatDateOnly, isOverdue, PRIORITY_LABELS } from './labels';
  import type { MilestoneDto, TaskDto, TaskStatus } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { GripVertical, Lock, MessageSquare, ListTodo } from 'lucide-svelte';

  export interface TaskCardProps {
    task: TaskDto;
    milestone?: MilestoneDto;
    lastIdByStatus: Record<TaskStatus, string | null>;
    readOnly?: boolean;
    ondragstart?: (task: TaskDto) => void;
    onmove: (status: TaskStatus, afterId: string | null) => void;
  }

  let {
    task,
    milestone,
    lastIdByStatus,
    readOnly = false,
    ondragstart,
    onmove,
  }: TaskCardProps = $props();

  const priorityTone = $derived(
    task.priority === 'urgent' || task.priority === 'high' ? 'danger' : 'neutral',
  );
</script>

<article
  class="group relative rounded-md border border-border bg-surface-raised p-3 text-sm"
  aria-labelledby={`task-title-${task.id}`}
  data-task-id={task.id}
>
  <div class="flex items-start gap-2">
    <button
      type="button"
      draggable={!readOnly}
      aria-label={`Drag ${task.title}`}
      class="mt-0.5 grid size-8 shrink-0 cursor-grab place-items-center rounded-sm text-text-muted hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] active:cursor-grabbing"
      ondragstart={(event) => {
        if (readOnly) {
          event.preventDefault();
          return;
        }
        event.dataTransfer?.setData('text/plain', task.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        ondragstart?.(task);
      }}
    >
      <GripVertical size={16} aria-hidden="true" />
    </button>
    <div class="min-w-0 flex-1">
      <h3 id={`task-title-${task.id}`} class="font-medium leading-snug">
        <a
          href={resolve('/(app)/projects/[id]/tasks/[taskId]', {
            id: task.projectId ?? '',
            taskId: task.id,
          })}
          class="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          {task.title}
        </a>
      </h3>
      <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-muted">
        <Badge tone={priorityTone}>{PRIORITY_LABELS[task.priority]}</Badge>
        {#if task.dueDate}
          <span class:font-semibold={isOverdue(task.dueDate)}>
            Due {formatDateOnly(task.dueDate)}{isOverdue(task.dueDate) ? ' (overdue)' : ''}
          </span>
        {/if}
        {#if milestone}
          <span class="truncate">{milestone.title}</span>
        {/if}
      </div>
      <div class="mt-2 flex flex-wrap items-center gap-3 text-xs text-text-muted">
        {#if task.assignee}
          <span class="flex items-center gap-1">
            <Avatar name={task.assignee.name} src={task.assignee.avatarUrl} class="size-6" />
            <span class="sr-only">Assigned to </span>{task.assignee.name}
          </span>
        {:else}
          <span>Unassigned</span>
        {/if}
        {#if task.visibility === 'private'}
          <span class="flex items-center gap-1">
            <Lock size={12} aria-hidden="true" /> Private
          </span>
        {/if}
        {#if task.todosCount > 0}
          <span class="flex items-center gap-1">
            <ListTodo size={12} aria-hidden="true" />
            {task.todosCount} {task.todosCount === 1 ? 'todo' : 'todos'}
          </span>
        {/if}
        {#if task.commentsCount > 0}
          <span class="flex items-center gap-1">
            <MessageSquare size={12} aria-hidden="true" />
            {task.commentsCount}
          </span>
        {/if}
      </div>
    </div>
  </div>
  {#if !readOnly}
    <div class="mt-2 flex justify-end">
      <TaskMoveMenu {task} {lastIdByStatus} onmove={onmove} />
    </div>
  {/if}
</article>
