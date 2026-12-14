<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Tabs from '$lib/components/ui/Tabs.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import MarkdownEditor from '$lib/components/MarkdownEditor.svelte';
  import SideChatsPanel from '$lib/features/chat/sidechats/SideChatsPanel.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import { projectsApi } from '$lib/features/projects/api';
  import TaskComments from '$lib/features/tasks/TaskComments.svelte';
  import TaskTodos from '$lib/features/tasks/TaskTodos.svelte';
  import { tasksApi } from '$lib/features/tasks/api';
  import {
    formatDateOnly,
    PRIORITY_LABELS,
    PRIORITY_ORDER,
    STATUS_LABELS,
    STATUS_ORDER,
  } from '$lib/features/tasks/labels';
  import { session } from '$lib/stores/session.svelte';
  import type {
    MilestoneDto,
    Priority,
    ProjectDto,
    TaskDto,
    TaskStatus,
    UpdateTaskInput,
  } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { getContext } from 'svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  let open = $state(true);
  let task = $state<TaskDto | null>(null);
  let milestones = $state<MilestoneDto[]>([]);
  let loading = $state(true);
  let notFound = $state(false);
  let loadError = $state('');
  let liveMessage = $state('');
  let conflict = $state<{ server: TaskDto; patch: UpdateTaskInput } | null>(null);
  let saving = $state(false);
  let loadedId = '';
  let tab = $state('todos');

  let titleDraft = $state('');
  let descriptionDraft = $state('');

  let publishOpen = $state(false);
  let publishing = $state(false);
  let publishError = $state('');
  let conflictBanner = $state<HTMLDivElement | null>(null);

  const projectId = $derived(page.params.id ?? '');
  const taskId = $derived(page.params.taskId ?? '');
  const members = $derived(project?.members ?? []);
  const readOnly = $derived(project?.status === 'archived');
  const isAuthor = $derived(Boolean(task && session.user?.id === task.createdBy));
  const canPublish = $derived(Boolean(task?.visibility === 'private' && isAuthor && !readOnly));

  const tabItems = $derived(
    task?.visibility === 'private'
      ? [
          { value: 'todos', label: 'Todos' },
          { value: 'activity', label: 'Activity' },
          { value: 'chat', label: 'Chat' },
        ]
      : [
          { value: 'todos', label: 'Todos' },
          { value: 'comments', label: 'Comments' },
          { value: 'activity', label: 'Activity' },
          { value: 'chat', label: 'Chat' },
        ],
  );

  $effect(() => {
    if (taskId && taskId !== loadedId) {
      loadedId = taskId;
      void load();
    }
  });

  async function load(): Promise<void> {
    loading = true;
    notFound = false;
    loadError = '';
    try {
      task = await tasksApi.get(taskId);
      titleDraft = task.title;
      descriptionDraft = task.description;
      if (projectId) {
        milestones = await projectsApi.milestones(projectId).catch(() => []);
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) notFound = true;
      else loadError = error instanceof Error ? error.message : 'Could not load this task.';
    } finally {
      loading = false;
    }
  }

  function close(): void {
    void goto(resolve('/(app)/projects/[id]/board', { id: projectId }));
  }

  function applyLocal(current: TaskDto, patch: UpdateTaskInput): TaskDto {
    const next: TaskDto = { ...current };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.description !== undefined) next.description = patch.description;
    if (patch.status !== undefined) next.status = patch.status;
    if (patch.priority !== undefined) next.priority = patch.priority;
    if (patch.dueDate !== undefined) next.dueDate = patch.dueDate;
    if (patch.milestoneId !== undefined) next.milestoneId = patch.milestoneId;
    if (patch.assigneeId !== undefined) {
      next.assignee =
        patch.assigneeId === null
          ? null
          : (members.find((member) => member.id === patch.assigneeId) ?? null);
    }
    return next;
  }

  async function savePatch(patch: Omit<UpdateTaskInput, 'version'>, version?: number): Promise<void> {
    if (!task || saving) return;
    const previous = task;
    const baseVersion = version ?? task.version;
    task = applyLocal(task, patch as UpdateTaskInput);
    saving = true;
    try {
      const updated = await tasksApi.update(task.id, { ...patch, version: baseVersion } as UpdateTaskInput);
      task = updated;
      titleDraft = updated.title;
      descriptionDraft = updated.description;
      liveMessage = 'Saved.';
    } catch (error) {
      task = previous;
      if (error instanceof ApiRequestError && error.code === 'version_conflict') {
        const details = error.details as { task?: TaskDto } | undefined;
        if (details?.task) {
          conflict = { server: details.task, patch: { ...patch, version: baseVersion } };
          liveMessage = 'Someone else edited this task. Reload or overwrite.';
          requestAnimationFrame(() => conflictBanner?.focus());
          return;
        }
      }
      liveMessage =
        error instanceof Error ? `Could not save. ${error.message}` : 'Could not save.';
    } finally {
      saving = false;
    }
  }

  function saveTitle(): void {
    if (!task) return;
    const title = titleDraft.trim();
    if (!title || title === task.title) return;
    void savePatch({ title });
  }

  function saveDescription(): void {
    if (!task || descriptionDraft === task.description) return;
    void savePatch({ description: descriptionDraft });
  }

  function reloadVersion(): void {
    if (!conflict) return;
    task = conflict.server;
    titleDraft = task.title;
    descriptionDraft = task.description;
    conflict = null;
    liveMessage = 'Loaded the other version.';
  }

  async function overwrite(): Promise<void> {
    if (!conflict) return;
    const { server, patch } = conflict;
    conflict = null;
    task = server;
    await savePatch(patch, server.version);
  }

  async function publish(): Promise<void> {
    if (!task) return;
    publishing = true;
    publishError = '';
    try {
      task = await tasksApi.publish(task.id);
      publishOpen = false;
      liveMessage = 'Task is now public.';
    } catch (error) {
      publishError = error instanceof Error ? error.message : 'Could not publish this task.';
    } finally {
      publishing = false;
    }
  }

  function onSheetChange(next: boolean): void {
    if (!next) close();
  }

  function assigneeChange(value: string): void {
    void savePatch({ assigneeId: value || null });
  }

  function dueChange(value: string): void {
    void savePatch({ dueDate: value || null });
  }

  function milestoneChange(value: string): void {
    void savePatch({ milestoneId: value || null });
  }
</script>

<svelte:head>
  <title>{task ? `${task.title} · collab` : 'Task · collab'}</title>
</svelte:head>

<Sheet
  bind:open
  title="Task details"
  onOpenChange={onSheetChange}
  widthClass="w-full sm:w-[32rem]"
  paddingClass="p-4 sm:p-6"
>
  <div class="space-y-5 px-4 py-2 sm:px-0 sm:py-0">
    <p class="sr-only" role="status" aria-live="polite">{liveMessage}</p>

    {#if loading}
      <div role="status" aria-busy="true" aria-label="Loading task" class="space-y-3">
        <Skeleton class="h-8 w-3/4" />
        <Skeleton class="h-24 w-full" />
      </div>
    {:else if notFound}
      <EmptyState
        title="Not found or you don't have access"
        description="This task may not exist, or it may be private."
      />
    {:else if loadError}
      <div role="alert" class="space-y-3">
        <p class="text-sm">{loadError}</p>
        <Button onclick={() => void load()}>Try again</Button>
      </div>
    {:else if task}
      {#if conflict}
        <div
          bind:this={conflictBanner}
          tabindex="-1"
          role="alert"
          class="rounded-md bg-warning/15 p-3 text-sm text-warning"
        >
          <p class="font-medium">Someone else edited this task.</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onclick={reloadVersion}>Reload their version</Button>
            <Button variant="danger" onclick={() => void overwrite()}>Overwrite</Button>
          </div>
        </div>
      {/if}

      <header class="space-y-2">
        <form
          class="flex flex-wrap items-center gap-2"
          onsubmit={(event) => {
            event.preventDefault();
            saveTitle();
          }}
        >
          <div class="min-w-48 flex-1">
            <label for="task-title" class="sr-only">Task title</label>
            <input
              id="task-title"
              bind:value={titleDraft}
              disabled={readOnly || saving}
              maxlength={500}
              class="min-h-11 w-full rounded-md border-0 bg-transparent px-0 text-xl font-semibold text-text focus-visible:outline-2 focus-visible:outline-offset-4"
            />
          </div>
          {#if titleDraft.trim() !== task.title}
            <Button type="submit" variant="secondary" size="sm" disabled={saving || readOnly}>
              Save
            </Button>
          {/if}
        </form>
        <div class="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <Badge tone={task.visibility === 'private' ? 'warning' : 'success'}>
            {task.visibility === 'private' ? 'Private' : 'Public'}
          </Badge>
          <span>Version {task.version}</span>
          {#if task.dueDate}
            <span>Due {formatDateOnly(task.dueDate)}</span>
          {/if}
          {#if task.visibility === 'private'}
            <span>Comments are available after you make this task public.</span>
          {/if}
          {#if canPublish}
            <Button variant="secondary" onclick={() => (publishOpen = true)}>Make public</Button>
          {/if}
        </div>
      </header>

      <div class="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        <label class="flex min-h-10 items-center justify-between gap-2 text-sm">
          <span class="text-text-muted">Status</span>
          <select
            value={task.status}
            disabled={readOnly || saving}
            onchange={(event) =>
              void savePatch({ status: (event.currentTarget as HTMLSelectElement).value as TaskStatus })}
            class="h-8 min-w-0 rounded-md bg-transparent px-2 text-right text-text hover:bg-surface-hover disabled:opacity-60"
          >
            {#each STATUS_ORDER as status (status)}
              <option value={status}>{STATUS_LABELS[status]}</option>
            {/each}
          </select>
        </label>
        <label class="flex min-h-10 items-center justify-between gap-2 text-sm">
          <span class="text-text-muted">Priority</span>
          <select
            value={task.priority}
            disabled={readOnly || saving}
            onchange={(event) =>
              void savePatch({ priority: (event.currentTarget as HTMLSelectElement).value as Priority })}
            class="h-8 min-w-0 rounded-md bg-transparent px-2 text-right text-text hover:bg-surface-hover disabled:opacity-60"
          >
            {#each PRIORITY_ORDER as priority (priority)}
              <option value={priority}>{PRIORITY_LABELS[priority]}</option>
            {/each}
          </select>
        </label>
        <label class="flex min-h-10 items-center justify-between gap-2 text-sm">
          <span class="text-text-muted">Assignee</span>
          <select
            value={task.assignee?.id ?? ''}
            disabled={readOnly || saving}
            onchange={(event) => assigneeChange((event.currentTarget as HTMLSelectElement).value)}
            class="h-8 min-w-0 rounded-md bg-transparent px-2 text-right text-text hover:bg-surface-hover disabled:opacity-60"
          >
            <option value="">Unassigned</option>
            {#each members as member (member.id)}
              <option value={member.id}>{member.name}</option>
            {/each}
          </select>
        </label>
        <label class="flex min-h-10 items-center justify-between gap-2 text-sm">
          <span class="text-text-muted">Due date</span>
          <input
            type="date"
            value={task.dueDate ?? ''}
            disabled={readOnly || saving}
            onchange={(event) => dueChange((event.currentTarget as HTMLInputElement).value)}
            class="h-8 min-w-0 rounded-md bg-transparent px-2 text-right text-text hover:bg-surface-hover disabled:opacity-60"
          />
        </label>
        <label class="flex min-h-10 items-center justify-between gap-2 text-sm sm:col-span-2">
          <span class="text-text-muted">Milestone</span>
          <select
            value={task.milestoneId ?? ''}
            disabled={readOnly || saving}
            onchange={(event) => milestoneChange((event.currentTarget as HTMLSelectElement).value)}
            class="h-8 min-w-0 rounded-md bg-transparent px-2 text-right text-text hover:bg-surface-hover disabled:opacity-60"
          >
            <option value="">No milestone</option>
            {#each milestones as milestone (milestone.id)}
              <option value={milestone.id}>{milestone.title}</option>
            {/each}
          </select>
        </label>
      </div>

      <div class="space-y-2">
        <MarkdownEditor label="Description" bind:value={descriptionDraft} disabled={readOnly} />
        {#if descriptionDraft !== task.description && !readOnly}
          <div class="flex justify-end">
            <Button onclick={saveDescription} disabled={saving}>Save description</Button>
          </div>
        {/if}
      </div>

      {#if task.visibility === 'private'}
        <p class="rounded-md bg-surface p-3 text-sm text-text-muted">
          This task is private. Its todos stay private to each person; comments open up after you
          publish it.
        </p>
      {/if}

      {#snippet panelContent(value: string)}
        {#if task && value === 'todos'}
          <TaskTodos taskId={task.id} {readOnly} />
        {:else if task && value === 'comments'}
          <TaskComments
            taskId={task.id}
            {members}
            currentUserId={session.user?.id ?? ''}
            isAdmin={session.user?.role === 'admin'}
            {readOnly}
          />
        {:else if task && value === 'activity'}
          <p class="text-sm text-text-muted">Activity for this task will appear here later.</p>
        {:else if task}
          <SideChatsPanel
            parentType="task"
            parentId={task.id}
            parentTitle={task.title}
            {readOnly}
          />
        {/if}
      {/snippet}
      <Tabs bind:value={tab} items={tabItems} panel={panelContent} />
    {/if}
  </div>
</Sheet>

<Toast message={liveMessage} />
<Dialog
  bind:open={publishOpen}
  title="Make this task public?"
  description="Project members will see it, and it cannot be made private again."
>
  {#if publishError}
    <p role="alert" class="text-sm text-danger">{publishError}</p>
  {/if}
  <div class="mt-4 flex justify-end gap-2">
    <Button variant="ghost" onclick={() => (publishOpen = false)} disabled={publishing}>
      Cancel
    </Button>
    <Button onclick={() => void publish()} loading={publishing}>Make public</Button>
  </div>
</Dialog>
