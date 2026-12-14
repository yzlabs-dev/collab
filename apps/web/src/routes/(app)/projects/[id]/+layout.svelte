<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { projectsApi } from '$lib/features/projects/api';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { FolderKanban, MoreHorizontal } from 'lucide-svelte';
  import { setContext, type Snippet } from 'svelte';
  import { session } from '$lib/stores/session.svelte';

  let { children }: { children: Snippet } = $props();

  let project = $state<ProjectDto | null>(null);
  let loading = $state(true);
  let notFound = $state(false);
  let loadError = $state('');
  let loadedId = '';
  let archiveOpen = $state(false);
  let archiving = $state(false);
  let archiveError = $state('');

  const id = $derived(page.params.id ?? '');
  const bleed = $derived(
    (page.data as unknown as { layout?: 'default' | 'bleed' }).layout === 'bleed',
  );
  const notesRoute = $derived(/^\/projects\/[^/]+\/notes(\/|$)/.test(page.url.pathname));

  const tabs = [
    { href: '', route: '/(app)/projects/[id]', label: 'Overview' },
    { href: '/board', route: '/(app)/projects/[id]/board', label: 'Board' },
    { href: '/milestones', route: '/(app)/projects/[id]/milestones', label: 'Milestones' },
    { href: '/notes', route: '/(app)/projects/[id]/notes', label: 'Notes' },
    { href: '/documents', route: '/(app)/projects/[id]/documents', label: 'Documents' },
    { href: '/chat', route: '/(app)/projects/[id]/chat', label: 'Chat' },
    { href: '/calendar', route: '/(app)/projects/[id]/calendar', label: 'Calendar' },
    { href: '/activity', route: '/(app)/projects/[id]/activity', label: 'Activity' },
  ] as const;

  $effect(() => {
    if (id && id !== loadedId) {
      loadedId = id;
      void load(id);
    }
  });

  async function load(projectId: string): Promise<void> {
    // A refresh keeps the current project rendered so open dialogs and their
    // focus survive; only a new project id shows the skeleton.
    if (!project || project.id !== projectId) loading = true;
    notFound = false;
    loadError = '';
    try {
      project = await projectsApi.get(projectId);
    } catch (error) {
      project = null;
      if (error instanceof ApiRequestError && error.status === 404) {
        notFound = true;
      } else {
        loadError = error instanceof Error ? error.message : 'Could not load this project.';
      }
    } finally {
      loading = false;
    }
  }

  function refresh(): Promise<void> {
    return load(id);
  }

  setContext(PROJECT_CONTEXT, {
    get project() {
      return project;
    },
    refresh,
  });

  const isAdmin = $derived(session.user?.role === 'admin');

  function projectActions() {
    if (!project || !isAdmin || project.status !== 'active') return [];
    return [{ label: 'Archive project', onSelect: () => (archiveOpen = true) }];
  }

  async function confirmArchive(): Promise<void> {
    if (!project) return;
    archiving = true;
    archiveError = '';
    try {
      await projectsApi.setArchived(project.id, true);
      archiveOpen = false;
      await goto(resolve('/projects'));
    } catch (error) {
      archiveError = error instanceof Error ? error.message : 'Could not archive this project.';
    } finally {
      archiving = false;
    }
  }

  function isCurrent(path: string): boolean {
    const base = `/projects/${id}`;
    const target = path === '' ? base : `${base}${path}`;
    return page.url.pathname === target || page.url.pathname === `${target}/`;
  }
</script>

<svelte:head>
  <title>{project ? `${project.name} · collab` : 'Project · collab'}</title>
</svelte:head>

{#if loading}
  <div role="status" aria-busy="true" aria-label="Loading project" class="space-y-4">
    <Skeleton class="h-8 w-64" />
    <Skeleton class="h-5 w-full max-w-md" />
    <Skeleton class="h-24 w-full" />
  </div>
{:else if notFound}
  <EmptyState
    title="Not found or you don't have access"
    description="This project may not exist, or a project admin needs to add you."
  >
    {#snippet icon()}<FolderKanban size={28} aria-hidden="true" />{/snippet}
    {#snippet action()}
      <Button href={resolve('/projects')} variant="secondary" size="sm">Back to projects</Button>
    {/snippet}
  </EmptyState>
{:else if loadError}
  <div role="alert" class="space-y-3">
    <p class="text-sm">{loadError}</p>
    <Button onclick={() => void refresh()}>Try again</Button>
  </div>
{:else if project}
  {#if bleed}
    <div class="flex h-full min-h-0 flex-col">
      <div class="shrink-0 px-4 pb-2 pt-4 lg:px-8 {notesRoute ? 'hidden lg:block' : ''}">
        {@render projectHeader()}
      </div>
      <div class="min-h-0 flex-1">{@render children()}</div>
    </div>
  {:else}
    <div class="space-y-5">
      {@render projectHeader()}
      {@render children()}
    </div>
  {/if}
{/if}

{#snippet projectHeader()}
  {#if project}
    <div class="space-y-5">
      {#if project.status === 'archived'}
        <div
          role="status"
          class="rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm text-text"
        >
          This project is archived. Editing is disabled until an admin unarchives it.
        </div>
      {/if}

      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-2xl font-semibold">{project.name}</h1>
            {#if project.status === 'archived'}
              <Badge tone="warning">Archived</Badge>
            {/if}
          </div>
          {#if project.description}
            <p class="max-w-3xl truncate text-sm text-text-muted">{project.description}</p>
          {/if}
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <ul class="flex list-none items-center p-0" aria-label="Project members">
            {#each project.members.slice(0, 5) as member (member.id)}
              <li class="-ml-2 first:ml-0">
                <Avatar name={member.name} src={member.avatarUrl} class="size-7 ring-2 ring-bg" />
              </li>
            {/each}
            {#if project.members.length > 5}
              <li class="-ml-2 text-xs text-text-muted">+{project.members.length - 5}</li>
            {/if}
          </ul>
          {#if projectActions().length > 0}
            <DropdownMenu
              label="Project actions"
              triggerLabel="Project options"
              items={projectActions()}
            >
              {#snippet trigger()}
                <MoreHorizontal size={18} aria-hidden="true" />
              {/snippet}
            </DropdownMenu>
          {/if}
        </div>
      </header>

      <nav aria-label="Project sections" class="project-tabs -mx-1">
        <ul class="flex list-none flex-wrap gap-1 border-b border-line p-0">
          {#each tabs as tab (tab.href)}
            <li class="shrink-0">
              <a
                href={resolve(tab.route, { id })}
                aria-current={isCurrent(tab.href) ? 'page' : undefined}
                class="flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-3 text-sm text-text-muted hover:text-text aria-[current=page]:border-accent aria-[current=page]:text-text"
              >
                {tab.label}
              </a>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
  {/if}
{/snippet}

<Dialog
  bind:open={archiveOpen}
  title="Archive this project?"
  description="The project becomes read-only. You can unarchive it later from the projects list."
>
  <p class="text-sm text-text">{project?.name ?? ''}</p>
  {#if archiveError}
    <p role="alert" class="mt-3 text-sm text-danger">{archiveError}</p>
  {/if}
  <div class="mt-4 flex justify-end gap-2">
    <Button variant="ghost" onclick={() => (archiveOpen = false)} disabled={archiving}>
      Cancel
    </Button>
    <Button variant="danger" onclick={() => void confirmArchive()} loading={archiving}>
      Archive project
    </Button>
  </div>
</Dialog>
