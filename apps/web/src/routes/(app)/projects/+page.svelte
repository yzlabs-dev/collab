<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { projectsApi } from '$lib/features/projects/api';
  import { projects } from '$lib/features/projects/store.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { ProjectDto, UserSummaryDto } from '@collab/shared';
  import { replaceState } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { FolderPlus, MoreHorizontal } from 'lucide-svelte';
  import { onMount } from 'svelte';

  let items = $state<ProjectDto[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let showArchived = $state(false);
  let search = $state('');
  let toast = $state('');
  let toastTone = $state<'info' | 'success' | 'error'>('info');

  let createOpen = $state(false);
  let name = $state('');
  let description = $state('');
  let memberIds = $state<string[]>([]);
  let users = $state<UserSummaryDto[]>([]);
  let memberFilter = $state('');
  let creating = $state(false);
  let createError = $state('');
  let nameError = $state('');
  let nameInput = $state<HTMLInputElement | null>(null);

  let pendingArchive = $state<{ project: ProjectDto; archived: boolean } | null>(null);
  let archiveOpen = $state(false);
  let archiving = $state(false);
  let archiveError = $state('');

  const filteredUsers = $derived(
    users.filter((user) => user.name.toLowerCase().includes(memberFilter.trim().toLowerCase())),
  );

  const isAdmin = $derived(session.user?.role === 'admin');
  const visibleItems = $derived(
    items.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase())),
  );

  onMount(() => {
    void load();
    // The shell's "New project" link lands with ?new=1 so the dialog opens
    // here; clear it so closing and refreshing does not reopen it.
    if (page.url.searchParams.get('new') === '1' && isAdmin) {
      void openCreate();
      replaceState(resolve('/projects'), {});
    }
  });

  async function load(): Promise<void> {
    loading = true;
    loadError = '';
    try {
      items = await projectsApi.list(showArchived);
      if (!showArchived) {
        projects.items = items;
        projects.loaded = true;
      }
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Could not load projects.';
    } finally {
      loading = false;
    }
  }

  async function toggleArchived(): Promise<void> {
    showArchived = !showArchived;
    await load();
  }

  async function openCreate(): Promise<void> {
    createError = '';
    nameError = '';
    name = '';
    description = '';
    memberIds = [];
    memberFilter = '';
    createOpen = true;
    if (users.length === 0) {
      try {
        users = await projectsApi.users();
      } catch {
        createError = 'Could not load the member directory.';
      }
    }
  }

  async function submitCreate(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    nameError = '';
    createError = '';
    if (!name.trim()) {
      nameError = 'Enter a project name.';
      nameInput?.focus();
      return;
    }
    creating = true;
    try {
      const project = await projectsApi.create({
        name: name.trim(),
        description: description.trim(),
        memberIds,
      });
      projects.upsert(project);
      if (showArchived || project.status === 'active') {
        items = [project, ...items];
      }
      toast = `Project “${project.name}” created.`;
      toastTone = 'success';
      createOpen = false;
    } catch (error) {
      createError =
        error instanceof ApiRequestError ? error.message : 'The project could not be created.';
    } finally {
      creating = false;
    }
  }

  function requestArchive(project: ProjectDto): void {
    pendingArchive = { project, archived: project.status === 'active' };
    archiveError = '';
    archiveOpen = true;
  }

  async function confirmArchive(): Promise<void> {
    if (!pendingArchive) return;
    archiving = true;
    archiveError = '';
    try {
      await projectsApi.setArchived(pendingArchive.project.id, pendingArchive.archived);
      const updated: ProjectDto = {
        ...pendingArchive.project,
        status: pendingArchive.archived ? 'archived' : 'active',
        archivedAt: pendingArchive.archived ? Date.now() : null,
      };
      projects.upsert(updated);
      items = items.map((item) => (item.id === updated.id ? updated : item));
      toast = pendingArchive.archived
        ? `“${updated.name}” archived.`
        : `“${updated.name}” unarchived.`;
      toastTone = 'success';
      archiveOpen = false;
      pendingArchive = null;
      if (updated.status === 'archived' && !showArchived) {
        items = items.filter((item) => item.id !== updated.id);
      }
    } catch (error) {
      archiveError = error instanceof Error ? error.message : 'The change did not go through.';
    } finally {
      archiving = false;
    }
  }

  function memberMenu(project: ProjectDto) {
    return [
      {
        label: project.status === 'active' ? 'Archive project' : 'Unarchive project',
        onSelect: () => requestArchive(project),
      },
    ];
  }
</script>

<svelte:head>
  <title>Projects · collab</title>
</svelte:head>

<div class="space-y-6">
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="text-2xl font-semibold">Projects</h1>
      <p class="mt-1 text-sm text-text-muted">Shared work, milestones and progress.</p>
    </div>
    {#if isAdmin}
      <Button onclick={() => void openCreate()}>
        <FolderPlus size={18} aria-hidden="true" />
        New project
      </Button>
    {/if}
  </header>

  <Toast message={toast} tone={toastTone} />

  <div class="flex flex-wrap items-center gap-3">
    <div class="min-w-56 flex-1">
      <Input label="Search projects" type="search" bind:value={search} placeholder="Search…" />
    </div>
    <label class="flex min-h-11 items-center gap-2 text-sm text-text">
      <input
        type="checkbox"
        checked={showArchived}
        onchange={() => void toggleArchived()}
        class="size-5 accent-[var(--accent)]"
      />
      Show archived
    </label>
    <p class="text-sm text-text-muted" aria-live="polite">
      {visibleItems.length}
      {visibleItems.length === 1 ? 'project' : 'projects'}
    </p>
  </div>

  {#if loading}
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading projects"
      class="grid grid-cols-1 gap-4 sm:grid-cols-2"
    >
      <Skeleton class="h-44 w-full" />
      <Skeleton class="h-44 w-full" />
    </div>
  {:else if loadError}
    <div role="alert" class="space-y-3">
      <p class="text-sm">{loadError}</p>
      <Button onclick={() => void load()}>Try again</Button>
    </div>
  {:else if items.length === 0}
    <EmptyState
      title="No projects yet"
      description={isAdmin
        ? 'Create a project to give your team a shared space.'
        : 'An admin can add you to a project.'}
    />
    {#if isAdmin}
      <div class="text-center">
        <Button onclick={() => void openCreate()}>New project</Button>
      </div>
    {/if}
  {:else}
    <ul class="grid grid-cols-1 list-none gap-3 p-0 sm:grid-cols-2">
      {#each visibleItems as project (project.id)}
        <li
          class="flex flex-col rounded-xl bg-surface p-4 transition-colors hover:bg-surface-hover"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h2 class="truncate text-lg font-semibold">
                <a
                  href={resolve('/(app)/projects/[id]', { id: project.id })}
                  class="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  {project.name}
                </a>
              </h2>
              {#if project.description}
                <p class="mt-1 line-clamp-2 text-sm text-text-muted">{project.description}</p>
              {/if}
            </div>
            <div class="flex shrink-0 items-center gap-2">
              {#if project.status === 'archived'}
                <Badge tone="warning">Archived</Badge>
              {/if}
              {#if isAdmin}
                <DropdownMenu
                  label="Actions"
                  triggerLabel={`Actions for ${project.name}`}
                  items={memberMenu(project)}
                >
                  {#snippet trigger()}
                    <MoreHorizontal size={18} aria-hidden="true" />
                  {/snippet}
                </DropdownMenu>
              {/if}
            </div>
          </div>

          <div class="mt-auto space-y-3 pt-4">
            <ProgressBar value={project.progress} label={`${project.name} progress`} />
            <div class="flex items-center justify-between gap-2">
              <ul class="flex list-none items-center p-0" aria-label={`${project.name} members`}>
                {#each project.members.slice(0, 4) as member (member.id)}
                  <li class="-ml-2 first:ml-0">
                    <Avatar
                      name={member.name}
                      src={member.avatarUrl}
                      class="size-7 ring-2 ring-surface"
                    />
                  </li>
                {/each}
                {#if project.members.length > 4}
                  <li class="-ml-2 text-xs text-text-muted">+{project.members.length - 4}</li>
                {/if}
              </ul>
              <p class="text-xs text-text-muted">
                {project.members.length}
                {project.members.length === 1 ? 'member' : 'members'}
              </p>
            </div>
          </div>
        </li>
      {:else}
        <li class="rounded-xl bg-surface p-6 text-center text-sm text-text-muted sm:col-span-2">
          No projects match “{search}”.
        </li>
      {/each}
    </ul>
  {/if}
</div>

<Dialog
  bind:open={createOpen}
  title="New project"
  description="Projects are visible to members and admins."
>
  <form class="space-y-4" onsubmit={(event) => void submitCreate(event)} novalidate>
    <Input label="Name" bind:value={name} error={nameError} maxlength={200} required />
    <Textarea label="Description" bind:value={description} rows={3} maxlength={2000} />
    <fieldset class="space-y-2">
      <legend class="text-sm font-medium text-text">Members</legend>
      <Input label="Find people" bind:value={memberFilter} type="search" />
      <div class="max-h-48 overflow-y-auto rounded-md bg-surface p-2">
        {#if filteredUsers.length === 0}
          <p class="text-sm text-text-muted">No matching people.</p>
        {:else}
          {#each filteredUsers as user (user.id)}
            <label class="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={memberIds.includes(user.id)}
                onchange={(event) => {
                  const input = event.currentTarget as HTMLInputElement;
                  memberIds = input.checked
                    ? [...memberIds, user.id]
                    : memberIds.filter((id) => id !== user.id);
                }}
                class="size-5 accent-[var(--accent)]"
              />
              {user.name}
            </label>
          {/each}
        {/if}
      </div>
    </fieldset>
    {#if createError}
      <p role="alert" class="text-sm text-danger">{createError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="ghost" onclick={() => (createOpen = false)} disabled={creating}>
        Cancel
      </Button>
      <Button type="submit" loading={creating}>Create project</Button>
    </div>
  </form>
</Dialog>

<Dialog
  bind:open={archiveOpen}
  title={pendingArchive?.archived ? 'Archive this project?' : 'Unarchive this project?'}
  description={pendingArchive?.archived
    ? 'The project becomes read-only. You can unarchive it later.'
    : 'Members can edit the project again.'}
>
  {#if pendingArchive}
    <p class="text-sm text-text">{pendingArchive.project.name}</p>
    {#if archiveError}
      <p role="alert" class="mt-3 text-sm text-danger">{archiveError}</p>
    {/if}
    <div class="mt-4 flex justify-end gap-2">
      <Button variant="ghost" onclick={() => (archiveOpen = false)} disabled={archiving}>
        Cancel
      </Button>
      <Button onclick={() => void confirmArchive()} disabled={archiving}>
        {archiving ? 'Saving…' : pendingArchive.archived ? 'Archive project' : 'Unarchive project'}
      </Button>
    </div>
  {/if}
</Dialog>
