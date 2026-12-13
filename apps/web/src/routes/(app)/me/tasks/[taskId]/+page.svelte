<!--
  Personal task detail: edit a task from My tasks. Project tasks link back to
  their project; private personal tasks never appear for other people.
-->
<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import MarkdownEditor from '$lib/components/MarkdownEditor.svelte';
  import { loadProjects } from '$lib/features/personal/api';
  import { tasksApi } from '$lib/features/tasks/api';
  import {
    formatDateOnly,
    PRIORITY_LABELS,
    PRIORITY_ORDER,
    STATUS_LABELS,
    STATUS_ORDER,
  } from '$lib/features/tasks/labels';
  import TaskTodos from '$lib/features/tasks/TaskTodos.svelte';
  import type { Priority, ProjectDto, TaskDto, TaskStatus, UpdateTaskInput } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';

  let task = $state<TaskDto | null>(null);
  let projects = $state<ProjectDto[]>([]);
  let loading = $state(true);
  let notFound = $state(false);
  let error = $state('');
  let message = $state('');
  let saving = $state(false);
  let titleDraft = $state('');
  let descriptionDraft = $state('');
  let deleteOpen = $state(false);
  let deleting = $state(false);
  let loadedId = '';

  const taskId = $derived(page.params.taskId ?? '');
  const project = $derived(projects.find((item) => item.id === task?.projectId) ?? null);

  $effect(() => {
    if (taskId && taskId !== loadedId) {
      loadedId = taskId;
      void load();
    }
  });

  async function load(): Promise<void> {
    loading = true;
    notFound = false;
    error = '';
    try {
      task = await tasksApi.get(taskId);
      titleDraft = task.title;
      descriptionDraft = task.description;
      if (task.projectId) {
        projects = await loadProjects();
      }
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 404) notFound = true;
      else error = cause instanceof Error ? cause.message : 'Could not load this task.';
    } finally {
      loading = false;
    }
  }

  async function save(patch: Omit<UpdateTaskInput, 'version'>): Promise<void> {
    if (!task || saving) return;
    saving = true;
    const previous = task;
    task = { ...task, ...patch } as TaskDto;
    try {
      task = await tasksApi.update(previous.id, { ...patch, version: previous.version } as UpdateTaskInput);
      titleDraft = task.title;
      descriptionDraft = task.description;
      message = 'Saved.';
    } catch (cause) {
      task = previous;
      message = cause instanceof Error ? `Could not save. ${cause.message}` : 'Could not save.';
    } finally {
      saving = false;
    }
  }

  function saveTitle(): void {
    if (!task) return;
    const title = titleDraft.trim();
    if (title && title !== task.title) void save({ title });
  }

  function saveDescription(): void {
    if (!task || descriptionDraft === task.description) return;
    void save({ description: descriptionDraft });
  }

  async function remove(): Promise<void> {
    if (!task || deleting) return;
    deleting = true;
    try {
      await tasksApi.remove(task.id);
      await goto(resolve('/(app)/me/tasks'));
    } catch (cause) {
      deleteOpen = false;
      message = cause instanceof Error ? cause.message : 'Could not delete this task.';
    } finally {
      deleting = false;
    }
  }
</script>

<svelte:head>
  <title>{task ? `${task.title} · collab` : 'My task · collab'}</title>
</svelte:head>

<Toast message={message} />

<div class="mx-auto max-w-3xl space-y-4">
  <a
    href={resolve('/(app)/me/tasks')}
    class="inline-flex min-h-11 items-center text-sm text-text-muted hover:text-text"
  >
    ← Back to my tasks
  </a>

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading task" class="space-y-3">
      <Skeleton class="h-8 w-2/3" />
      <Skeleton class="h-32 w-full" />
    </div>
  {:else if notFound}
    <EmptyState
      title="Not found or you don't have access"
      description="This task may not exist, or it may belong to someone else."
    />
  {:else if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
    <Button variant="secondary" onclick={() => void load()}>Try again</Button>
  {:else if task}
    <header class="space-y-2">
      <form
        class="flex flex-wrap items-end gap-2"
        onsubmit={(event) => {
          event.preventDefault();
          saveTitle();
        }}
      >
        <div class="min-w-48 flex-1">
          <Input label="Task title" bind:value={titleDraft} maxlength={500} />
        </div>
        {#if titleDraft.trim() !== task.title}
          <Button type="submit" variant="secondary" disabled={saving}>Save title</Button>
        {/if}
      </form>
      <div class="flex flex-wrap items-center gap-2 text-xs text-text-muted">
        <Badge tone={task.projectId ? 'success' : 'warning'}>
          {task.projectId ? 'Project task' : 'Private'}
        </Badge>
        {#if project}
          <a
            href={resolve('/(app)/projects/[id]', { id: project.id })}
            class="text-accent underline-offset-2 hover:underline"
          >
            {project.name}
          </a>
        {/if}
        {#if task.dueDate}<span>Due {formatDateOnly(task.dueDate)}</span>{/if}
        <span>Version {task.version}</span>
      </div>
      {#if !task.projectId}
        <p class="text-xs text-text-muted">
          Personal tasks are visible only to you and never appear in project views.
        </p>
      {/if}
    </header>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Status</span>
        <select
          value={task.status}
          disabled={saving}
          onchange={(event) =>
            void save({ status: (event.currentTarget as HTMLSelectElement).value as TaskStatus })}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          {#each STATUS_ORDER as status (status)}
            <option value={status}>{STATUS_LABELS[status]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Priority</span>
        <select
          value={task.priority}
          disabled={saving}
          onchange={(event) =>
            void save({ priority: (event.currentTarget as HTMLSelectElement).value as Priority })}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          {#each PRIORITY_ORDER as priority (priority)}
            <option value={priority}>{PRIORITY_LABELS[priority]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm sm:col-span-2">
        <span class="font-medium">Due date</span>
        <input
          type="date"
          value={task.dueDate ?? ''}
          disabled={saving}
          onchange={(event) =>
            void save({ dueDate: (event.currentTarget as HTMLInputElement).value || null })}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        />
      </label>
    </div>

    <div class="space-y-2">
      <MarkdownEditor label="Description" bind:value={descriptionDraft} />
      {#if descriptionDraft !== task.description}
        <div class="flex justify-end">
          <Button onclick={saveDescription} disabled={saving}>Save description</Button>
        </div>
      {/if}
    </div>

    <section class="rounded-lg border border-border bg-surface p-4" aria-labelledby="todos-heading">
      <TaskTodos taskId={task.id} />
    </section>

    <div class="flex justify-end">
      <Button variant="danger" onclick={() => (deleteOpen = true)}>Delete task</Button>
    </div>
  {/if}
</div>

<Dialog
  bind:open={deleteOpen}
  title="Delete task?"
  description="The task and its todos will be removed. This cannot be undone."
>
  <div class="flex justify-end gap-2">
    <Button variant="secondary" onclick={() => (deleteOpen = false)}>Cancel</Button>
    <Button variant="danger" loading={deleting} onclick={() => void remove()}>Delete task</Button>
  </div>
</Dialog>
