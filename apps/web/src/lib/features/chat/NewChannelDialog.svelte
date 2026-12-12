<!--
  NewChannelDialog: creates a workspace channel or a project channel. Project
  channels are added to every current project member by the API.
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import { projects } from '$lib/features/projects/store.svelte';
  import { chatApi } from './api';

  export interface NewChannelDialogProps {
    open?: boolean;
    scope?: 'all' | 'project';
    projectId?: string;
    oncreated: (channel: ChannelDto) => void;
  }

  let {
    open = $bindable(false),
    scope = 'all',
    projectId,
    oncreated,
  }: NewChannelDialogProps = $props();

  let name = $state('');
  let topic = $state('');
  let kind = $state<'workspace' | 'project'>('workspace');
  let selectedProjectId = $state('');
  let error = $state('');
  let busy = $state(false);

  $effect(() => {
    if (scope === 'project') kind = 'project';
    if (projectId && selectedProjectId === '') selectedProjectId = projectId;
  });

  const effectiveKind = $derived(scope === 'project' ? 'project' : kind);
  const effectiveProjectId = $derived(scope === 'project' ? projectId : selectedProjectId);

  async function submit(): Promise<void> {
    if (busy) return;
    const channelName = name.trim();
    if (!channelName) {
      error = 'Give the channel a name.';
      return;
    }
    if (effectiveKind === 'project' && !effectiveProjectId) {
      error = 'Choose a project for this channel.';
      return;
    }
    busy = true;
    error = '';
    try {
      const channel = await chatApi.createChannel({
        kind: effectiveKind,
        name: channelName,
        topic: topic.trim(),
        ...(effectiveKind === 'project' ? { projectId: effectiveProjectId } : {}),
      });
      name = '';
      topic = '';
      open = false;
      oncreated(channel);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not create the channel.';
    } finally {
      busy = false;
    }
  }
</script>

<Dialog bind:open title="New channel" description="Channels keep a team conversation together.">
  <form
    class="space-y-3"
    onsubmit={(event) => {
      event.preventDefault();
      void submit();
    }}
  >
    {#if scope === 'all'}
      <div class="flex flex-col gap-1">
        <label for="channel-kind" class="text-sm font-medium text-text">Channel type</label>
        <select
          id="channel-kind"
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          bind:value={kind}
        >
          <option value="workspace">Workspace channel</option>
          <option value="project">Project channel</option>
        </select>
      </div>
    {/if}

    {#if effectiveKind === 'project' && scope === 'all'}
      <div class="flex flex-col gap-1">
        <label for="channel-project" class="text-sm font-medium text-text">Project</label>
        <select
          id="channel-project"
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          bind:value={selectedProjectId}
        >
          <option value="">Choose a project</option>
          {#each projects.items as project (project.id)}
            <option value={project.id}>{project.name}</option>
          {/each}
        </select>
      </div>
    {/if}

    <Input label="Name" bind:value={name} maxlength={100} required />
    <Textarea label="Topic (optional)" bind:value={topic} maxlength={500} rows={2} />

    {#if error}
      <p role="alert" class="text-sm text-danger">{error}</p>
    {/if}

    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" loading={busy}>Create channel</Button>
    </div>
  </form>
</Dialog>
