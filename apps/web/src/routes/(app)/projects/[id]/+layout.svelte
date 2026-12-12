<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { projectsApi } from '$lib/features/projects/api';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import type { ProjectDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { FolderKanban } from 'lucide-svelte';
  import { setContext, type Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  let project = $state<ProjectDto | null>(null);
  let loading = $state(true);
  let notFound = $state(false);
  let loadError = $state('');
  let loadedId = '';

  const id = $derived(page.params.id ?? '');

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
      <a
        href={resolve('/projects')}
        class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-surface-raised"
      >
        Back to projects
      </a>
    {/snippet}
  </EmptyState>
{:else if loadError}
  <div role="alert" class="space-y-3">
    <p class="text-sm">{loadError}</p>
    <Button onclick={() => void refresh()}>Try again</Button>
  </div>
{:else if project}
  <div class="space-y-5">
    {#if project.status === 'archived'}
      <div
        role="status"
        class="rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm text-text"
      >
        This project is archived. Editing is disabled until an admin unarchives it.
      </div>
    {/if}

    <header class="space-y-1">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="text-2xl font-semibold">{project.name}</h1>
        {#if project.status === 'archived'}
          <span
            class="rounded-full border border-warning px-2 py-0.5 text-xs font-medium text-warning"
          >
            Archived
          </span>
        {/if}
      </div>
      {#if project.description}
        <p class="max-w-3xl text-sm text-text-muted">{project.description}</p>
      {/if}
    </header>

    <nav aria-label="Project sections" class="project-tabs">
      <ul class="flex list-none gap-1 overflow-x-auto border-b border-border p-0">
        {#each tabs as tab (tab.href)}
          <li class="shrink-0">
            <a
              href={resolve(tab.route, { id })}
              aria-current={isCurrent(tab.href) ? 'page' : undefined}
              class="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm text-text-muted hover:text-text aria-[current=page]:border-accent aria-[current=page]:text-text"
            >
              {tab.label}
            </a>
          </li>
        {/each}
      </ul>
    </nav>

    {@render children()}
  </div>
{/if}
