<!--
  Milestones: ordered list with inline completion, progress, edit/delete and
  keyboard reordering. Drag handles reorder with the pointer; the Reorder menu
  is the keyboard and assistive-technology alternative.
-->
<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- board links carry a milestone query filter */
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import SideChatsDialog from '$lib/features/chat/sidechats/SideChatsDialog.svelte';
  import { projectsApi } from '$lib/features/projects/api';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import { session } from '$lib/stores/session.svelte';
  import type { MilestoneDto, ProjectDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { getContext, onMount } from 'svelte';
  import { Flag, GripVertical, MessageSquare, Pencil, Trash2 } from 'lucide-svelte';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  let milestones = $state<MilestoneDto[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let message = $state('');
  let messageTone = $state<'info' | 'success' | 'error'>('info');
  let announce = $state('');

  let createOpen = $state(false);
  let editOpen = $state(false);
  let deleteOpen = $state(false);
  let chatOpen = $state(false);
  let chatTarget = $state<MilestoneDto | null>(null);
  let editing = $state<MilestoneDto | null>(null);
  let deleting = $state<MilestoneDto | null>(null);
  let formTitle = $state('');
  let formDescription = $state('');
  let formDueDate = $state('');
  let formError = $state('');
  let saving = $state(false);

  let dragId = $state<string | null>(null);
  let dragOverId = $state<string | null>(null);

  const projectId = $derived(project?.id ?? '');
  const readOnly = $derived(project?.status === 'archived');
  const isAdmin = $derived(session.user?.role === 'admin');
  const today = new Date().toLocaleDateString('en-CA');

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    if (!projectId) return;
    loading = true;
    loadError = '';
    try {
      milestones = await projectsApi.milestones(projectId);
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Could not load milestones.';
    } finally {
      loading = false;
    }
  }

  function openCreate(): void {
    formTitle = '';
    formDescription = '';
    formDueDate = '';
    formError = '';
    createOpen = true;
  }

  function openEdit(milestone: MilestoneDto): void {
    editing = milestone;
    formTitle = milestone.title;
    formDescription = milestone.description;
    formDueDate = milestone.dueDate ?? '';
    formError = '';
    editOpen = true;
  }

  function validate(): boolean {
    if (!formTitle.trim()) {
      formError = 'Add a title.';
      return false;
    }
    if (formTitle.trim().length > 500) {
      formError = 'Keep the title under 500 characters.';
      return false;
    }
    if (formDueDate && !/^\d{4}-\d{2}-\d{2}$/.test(formDueDate)) {
      formError = 'Choose a valid due date.';
      return false;
    }
    formError = '';
    return true;
  }

  async function create(): Promise<void> {
    if (!validate() || saving) return;
    saving = true;
    try {
      const created = await projectsApi.createMilestone(projectId, {
        title: formTitle.trim(),
        description: formDescription.trim(),
        dueDate: formDueDate || null,
      });
      milestones = [...milestones, created];
      createOpen = false;
      message = `“${created.title}” added.`;
      messageTone = 'success';
      announce = `Milestone ${created.title} added.`;
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Could not create this milestone.';
    } finally {
      saving = false;
    }
  }

  async function saveEdit(): Promise<void> {
    if (!editing || !validate() || saving) return;
    saving = true;
    const original = editing;
    try {
      const updated = await projectsApi.updateMilestone(original.id, {
        title: formTitle.trim(),
        description: formDescription.trim(),
        dueDate: formDueDate || null,
      });
      milestones = milestones.map((item) => (item.id === updated.id ? updated : item));
      editOpen = false;
      editing = null;
      message = `“${updated.title}” updated.`;
      messageTone = 'success';
      announce = `Milestone ${updated.title} updated.`;
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Could not save this milestone.';
    } finally {
      saving = false;
    }
  }

  async function toggleStatus(milestone: MilestoneDto): Promise<void> {
    if (readOnly) return;
    const next = milestone.status === 'completed' ? 'open' : 'completed';
    const before = milestones;
    milestones = milestones.map((item) =>
      item.id === milestone.id
        ? {
            ...item,
            status: next,
            completedAt: next === 'completed' ? Date.now() : null,
          }
        : item,
    );
    try {
      const updated = await projectsApi.updateMilestone(milestone.id, { status: next });
      milestones = milestones.map((item) => (item.id === updated.id ? updated : item));
      announce =
        next === 'completed'
          ? `Milestone ${milestone.title} marked completed.`
          : `Milestone ${milestone.title} reopened.`;
    } catch (error) {
      milestones = before;
      message = error instanceof Error ? error.message : 'Could not change the status.';
      messageTone = 'error';
    }
  }

  function openDelete(milestone: MilestoneDto): void {
    deleting = milestone;
    deleteOpen = true;
  }

  function openChat(milestone: MilestoneDto): void {
    chatTarget = milestone;
    chatOpen = true;
  }

  async function remove(): Promise<void> {
    if (!deleting || saving) return;
    saving = true;
    const target = deleting;
    const before = milestones;
    milestones = milestones.filter((item) => item.id !== target.id);
    try {
      await projectsApi.deleteMilestone(target.id);
      deleteOpen = false;
      deleting = null;
      message = `“${target.title}” deleted.`;
      messageTone = 'success';
      announce = `Milestone ${target.title} deleted.`;
    } catch (error) {
      milestones = before;
      deleteOpen = false;
      message = error instanceof Error ? error.message : 'Could not delete this milestone.';
      messageTone = 'error';
    } finally {
      saving = false;
    }
  }

  async function persistOrder(ordered: MilestoneDto[], moved: MilestoneDto): Promise<void> {
    const index = ordered.findIndex((item) => item.id === moved.id);
    const afterId = index <= 0 ? null : (ordered[index - 1]?.id ?? null);
    try {
      await projectsApi.moveMilestone(moved.id, { afterId });
      announce = `Milestone ${moved.title} moved to position ${index + 1} of ${ordered.length}.`;
    } catch (error) {
      await load();
      message = error instanceof Error ? error.message : 'Could not reorder milestones.';
      messageTone = 'error';
    }
  }

  function moveTo(milestone: MilestoneDto, targetIndex: number): void {
    if (readOnly) return;
    const currentIndex = milestones.findIndex((item) => item.id === milestone.id);
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= milestones.length) return;
    if (currentIndex === targetIndex) return;
    const ordered = [...milestones];
    ordered.splice(currentIndex, 1);
    ordered.splice(targetIndex, 0, milestone);
    milestones = ordered;
    void persistOrder(ordered, milestone);
  }

  function onDragStart(event: DragEvent, milestone: MilestoneDto): void {
    dragId = milestone.id;
    event.dataTransfer?.setData('text/plain', milestone.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  function onDragOver(event: DragEvent, milestone: MilestoneDto): void {
    event.preventDefault();
    if (dragId && dragId !== milestone.id) dragOverId = milestone.id;
  }

  function onDrop(event: DragEvent, milestone: MilestoneDto): void {
    event.preventDefault();
    const id = dragId;
    dragId = null;
    dragOverId = null;
    if (!id || id === milestone.id) return;
    const moved = milestones.find((item) => item.id === id);
    if (!moved) return;
    moveTo(
      moved,
      milestones.findIndex((item) => item.id === milestone.id),
    );
  }

  function reorderItems(
    milestone: MilestoneDto,
  ): { label: string; disabled?: boolean; onSelect: () => void }[] {
    const index = milestones.findIndex((item) => item.id === milestone.id);
    return [
      {
        label: 'Move up',
        disabled: readOnly || index <= 0,
        onSelect: () => moveTo(milestone, index - 1),
      },
      {
        label: 'Move down',
        disabled: readOnly || index === milestones.length - 1,
        onSelect: () => moveTo(milestone, index + 1),
      },
    ];
  }

  function statusLabel(milestone: MilestoneDto): string {
    return milestone.status === 'completed' ? 'Completed' : 'Open';
  }

  function overdue(milestone: MilestoneDto): boolean {
    return Boolean(milestone.dueDate && milestone.dueDate < today && milestone.status === 'open');
  }

  function taskLabel(milestone: MilestoneDto): string {
    const { done, total } = milestone.taskCounts;
    return `${done} of ${total} ${total === 1 ? 'task' : 'tasks'}`;
  }
</script>

<svelte:head>
  <title>{project ? `Milestones · ${project.name} · collab` : 'Milestones · collab'}</title>
</svelte:head>

<Toast {message} tone={messageTone} />
<p class="sr-only" aria-live="polite">{announce}</p>

<div class="space-y-4">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h2 class="text-lg font-semibold">Milestones</h2>
      <p class="text-sm text-text-muted">Ordered checkpoints with task progress.</p>
    </div>
    {#if !readOnly && milestones.length > 0}
      <Button onclick={openCreate}>New milestone</Button>
    {/if}
  </div>

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading milestones" class="space-y-3">
      <Skeleton class="h-24 w-full" />
      <Skeleton class="h-24 w-full" />
    </div>
  {:else if loadError}
    <div role="alert" class="space-y-3">
      <p class="text-sm">{loadError}</p>
      <Button onclick={() => void load()}>Try again</Button>
    </div>
  {:else if milestones.length === 0}
    <EmptyState
      title="No milestones yet"
      description="Break this project into checkpoints so everyone can see progress."
    >
      {#snippet icon()}<Flag size={28} aria-hidden="true" />{/snippet}
      {#snippet action()}
        {#if !readOnly}
          <Button onclick={openCreate}>Add the first milestone</Button>
        {/if}
      {/snippet}
    </EmptyState>
  {:else}
    <ol class="list-none space-y-3 p-0" aria-label="Milestones in order">
      {#each milestones as milestone, index (milestone.id)}
        <li
          class="group rounded-xl bg-surface p-4 {dragOverId === milestone.id
            ? 'ring-2 ring-accent'
            : ''}"
          ondragover={(event) => onDragOver(event, milestone)}
          ondragleave={() => {
            if (dragOverId === milestone.id) dragOverId = null;
          }}
          ondrop={(event) => onDrop(event, milestone)}
        >
          <div class="flex items-start gap-3">
            {#if !readOnly}
              <button
                type="button"
                draggable="true"
                aria-label={`Drag to reorder ${milestone.title}`}
                title="Drag to reorder"
                class="mt-1 inline-grid size-8 cursor-grab place-items-center rounded-md text-text-muted opacity-0 hover:bg-surface-raised hover:text-text focus-visible:opacity-100 group-hover:opacity-100 active:cursor-grabbing"
                ondragstart={(event) => onDragStart(event, milestone)}
                ondragend={() => {
                  dragId = null;
                  dragOverId = null;
                }}
              >
                <GripVertical size={16} aria-hidden="true" />
              </button>
            {:else}
              <span
                class="mt-1 inline-grid size-8 place-items-center text-text-muted"
                aria-hidden="true"
              >
                <GripVertical size={16} />
              </span>
            {/if}

            <div class="min-w-0 flex-1 space-y-2">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h3 class="text-base font-semibold">{milestone.title}</h3>
                  <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted">
                    <span>
                      {#if milestone.dueDate}
                        Due {milestone.dueDate}
                      {:else}
                        No due date
                      {/if}
                    </span>
                    {#if overdue(milestone)}
                      <span class="font-medium text-danger">Overdue</span>
                    {/if}
                    <span aria-hidden="true">·</span>
                    <span>Position {index + 1} of {milestones.length}</span>
                  </p>
                </div>
                <div class="flex items-center gap-2">
                  <label class="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      class="size-4 accent-accent"
                      checked={milestone.status === 'completed'}
                      disabled={readOnly}
                      aria-label={`Mark ${milestone.title} as ${
                        milestone.status === 'completed' ? 'open' : 'completed'
                      }`}
                      onchange={() => void toggleStatus(milestone)}
                    />
                    <span>{statusLabel(milestone)}</span>
                  </label>
                  <DropdownMenu
                    label="Reorder"
                    triggerLabel={`Reorder ${milestone.title}`}
                    items={reorderItems(milestone)}
                  />
                  <IconButton
                    label={`Chat about ${milestone.title}`}
                    onclick={() => openChat(milestone)}
                  >
                    <MessageSquare size={16} aria-hidden="true" />
                  </IconButton>
                  {#if !readOnly}
                    <IconButton
                      label={`Edit ${milestone.title}`}
                      onclick={() => openEdit(milestone)}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </IconButton>
                  {/if}
                  {#if !readOnly && (isAdmin || milestone.createdBy === session.user?.id)}
                    <IconButton
                      label={`Delete ${milestone.title}`}
                      onclick={() => openDelete(milestone)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </IconButton>
                  {/if}
                </div>
              </div>

              {#if milestone.description}
                <p class="max-w-3xl whitespace-pre-line text-sm text-text-muted">
                  {milestone.description}
                </p>
              {/if}

              <div class="flex flex-wrap items-center gap-3">
                <ProgressBar
                  value={milestone.percent}
                  label={`${milestone.title} progress`}
                  class="min-w-48 flex-1"
                />
                <span class="text-sm text-text-muted">{taskLabel(milestone)}</span>
                <a
                  href={`${resolve('/(app)/projects/[id]/board', { id: projectId })}?milestone=${milestone.id}`}
                  class="text-sm text-accent-fg underline-offset-2 hover:underline"
                >
                  View tasks
                </a>
              </div>
            </div>
          </div>
        </li>
      {/each}
    </ol>
  {/if}
</div>

<Dialog
  bind:open={createOpen}
  title="New milestone"
  description="Milestones group tasks into checkpoints."
>
  <form
    class="space-y-3"
    onsubmit={(event) => {
      event.preventDefault();
      void create();
    }}
  >
    <Input label="Title" bind:value={formTitle} maxlength={500} error={formError || undefined} />
    <Textarea label="Description" bind:value={formDescription} rows={4} maxlength={5000} />
    <Input label="Due date" type="date" bind:value={formDueDate} />
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (createOpen = false)}>Cancel</Button>
      <Button type="submit" loading={saving}>Create milestone</Button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={editOpen} title="Edit milestone" description="Changes save immediately.">
  <form
    class="space-y-3"
    onsubmit={(event) => {
      event.preventDefault();
      void saveEdit();
    }}
  >
    <Input label="Title" bind:value={formTitle} maxlength={500} error={formError || undefined} />
    <Textarea label="Description" bind:value={formDescription} rows={4} maxlength={5000} />
    <Input label="Due date" type="date" bind:value={formDueDate} />
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (editOpen = false)}>Cancel</Button>
      <Button type="submit" loading={saving}>Save changes</Button>
    </div>
  </form>
</Dialog>

<Dialog
  bind:open={deleteOpen}
  title="Delete milestone?"
  description="Tasks stay in the project but are unlinked from this milestone. This cannot be undone."
>
  <div class="flex justify-end gap-2">
    <Button variant="secondary" onclick={() => (deleteOpen = false)}>Cancel</Button>
    <Button variant="danger" loading={saving} onclick={() => void remove()}>
      Delete milestone
    </Button>
  </div>
</Dialog>

{#if chatTarget}
  <SideChatsDialog
    bind:open={chatOpen}
    parentType="milestone"
    parentId={chatTarget.id}
    parentTitle={chatTarget.title}
    {readOnly}
  />
{/if}
