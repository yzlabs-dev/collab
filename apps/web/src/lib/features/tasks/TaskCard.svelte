<!--
  TaskCard: board card. The whole card opens the task; a dedicated handle starts a drag.
  Keyboard: the title link opens the task; the Move menu moves it without dragging.
  Usage: <TaskCard task={task} ... />
-->
<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import TaskMoveMenu from './TaskMoveMenu.svelte';
  import { formatDateOnly, isOverdue, PRIORITY_LABELS } from './labels';
  import type { MilestoneDto, Priority, TaskDto, TaskStatus } from '@collab/shared';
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

  const priorityDot: Record<Priority, string> = {
    urgent: 'bg-priority-urgent',
    high: 'bg-priority-high',
    medium: 'bg-priority-medium',
    low: 'bg-priority-low',
  };
</script>

<article
  class="group relative rounded-lg bg-surface-raised p-3 text-sm shadow-sm transition-colors hover:bg-surface-hover"
  aria-labelledby={`task-title-${task.id}`}
  data-task-id={task.id}
>
  <div class="min-w-0">
    <h3 id={`task-title-${task.id}`} class="line-clamp-2 font-medium leading-snug">
      <a
        href={resolve('/(app)/projects/[id]/tasks/[taskId]', {
          id: task.projectId ?? '',
          taskId: task.id,
        })}
        class="rounded-sm outline-offset-2 hover:underline focus-visible:outline-2"
      >
        {task.title}
      </a>
    </h3>
  </div>

  <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
    <span class="inline-flex items-center gap-1.5">
      <span class="size-2 rounded-full {priorityDot[task.priority]}" aria-hidden="true"></span>
      {PRIORITY_LABELS[task.priority]}
    </span>
    {#if task.dueDate}
      <span
        class="rounded px-1.5 py-0.5 {isOverdue(task.dueDate)
          ? 'bg-danger/10 font-medium text-danger'
          : 'bg-surface'}"
      >
        {isOverdue(task.dueDate) ? 'Overdue' : 'Due'} {formatDateOnly(task.dueDate)}
      </span>
    {/if}
    {#if milestone}
      <span class="max-w-40 truncate rounded bg-surface px-1.5 py-0.5">
        {milestone.title}
      </span>
    {/if}
    {#if task.visibility === 'private'}
      <span class="inline-flex items-center gap-1" aria-label="Private task">
        <Lock size={12} aria-hidden="true" />
        <span class="sr-only">Private</span>
      </span>
    {/if}
    {#if task.todosCount > 0}
      <span class="inline-flex items-center gap-1">
        <ListTodo size={12} aria-hidden="true" />
        {task.todosCount} {task.todosCount === 1 ? 'todo' : 'todos'}
      </span>
    {/if}
    {#if task.commentsCount > 0}
      <span class="inline-flex items-center gap-1">
        <MessageSquare size={12} aria-hidden="true" />
        {task.commentsCount}
      </span>
    {/if}
    <span class="ml-auto flex shrink-0 items-center gap-0.5">
      {#if task.assignee}
        <Avatar name={task.assignee.name} src={task.assignee.avatarUrl} size={20} />
        <span class="sr-only">Assigned to {task.assignee.name}</span>
      {:else}
        <span class="sr-only">Unassigned</span>
      {/if}
      {#if !readOnly}
        <button
          type="button"
          draggable="true"
          aria-label={`Drag ${task.title}`}
          class="grid size-7 cursor-grab place-items-center rounded-md text-text-subtle hover:bg-surface hover:text-text active:cursor-grabbing"
          ondragstart={(event) => {
            event.dataTransfer?.setData('text/plain', task.id);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
            ondragstart?.(task);
          }}
        >
          <GripVertical size={14} aria-hidden="true" />
        </button>
        <TaskMoveMenu {task} {lastIdByStatus} onmove={onmove} />
      {/if}
    </span>
  </div>
</article>
