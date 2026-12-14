<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Kbd from '$lib/components/ui/Kbd.svelte';
  import ListRow from '$lib/components/ui/ListRow.svelte';
  import Popover from '$lib/components/ui/Popover.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import SectionHeader from '$lib/components/ui/SectionHeader.svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import Separator from '$lib/components/ui/Separator.svelte';
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import Switch from '$lib/components/ui/Switch.svelte';
  import Tabs from '$lib/components/ui/Tabs.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import Tooltip from '$lib/components/ui/Tooltip.svelte';
  import { Bell, Folder, Hash, Inbox, Plus, Settings } from 'lucide-svelte';

  let name = $state('Ada Lovelace');
  let email = $state('ada@example.com');
  let notes = $state('A short note.');
  let priority = $state('medium');
  let done = $state(true);
  let announce = $state(false);
  let tab = $state('overview');
  let dialogOpen = $state(false);
  let sheetOpen = $state(false);
  let popoverOpen = $state(false);

  const priorityOptions = [
    { value: 'urgent', label: 'Urgent' },
    { value: 'high', label: 'High' },
    { value: 'medium', label: 'Medium' },
    { value: 'low', label: 'Low' },
  ];

  const tabItems = [
    { value: 'overview', label: 'Overview', content: 'Overview panel content.' },
    { value: 'board', label: 'Board', content: 'Board panel content.' },
    { value: 'activity', label: 'Activity', content: 'Activity panel content.' },
  ];
</script>

<div class="mx-auto max-w-5xl space-y-6 p-6">
  <header>
    <h1 class="text-2xl font-semibold text-text">UI primitives</h1>
    <p class="mt-1 text-sm text-text-muted">
      Development only. Every recipe, size and state in one place.
    </p>
  </header>

  <Separator />

  <section class="space-y-3">
    <SectionHeader title="Buttons">
      {#snippet action()}
        <IconButton label="Add item"><Plus size={16} aria-hidden="true" /></IconButton>
      {/snippet}
    </SectionHeader>
    <div class="flex flex-wrap items-center gap-2">
      <Button>Primary</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="danger">Delete</Button>
      <Button variant="icon" aria-label="Settings">
        <Settings size={18} aria-hidden="true" />
      </Button>
      <Button variant="secondary" loading>Loading</Button>
      <Button variant="secondary" disabled>Disabled</Button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm">Small</Button>
      <Button size="md" variant="secondary">Medium</Button>
      <Button size="lg" variant="ghost">Large</Button>
      <IconButton label="Notifications"><Bell size={18} aria-hidden="true" /></IconButton>
    </div>
  </section>

  <section class="grid gap-4 md:grid-cols-2">
    <div class="space-y-3">
      <SectionHeader title="Fields" />
      <Input label="Name" bind:value={name} />
      <Input label="Email" type="email" bind:value={email} error="Use a team email." />
      <Select label="Priority" bind:value={priority} options={priorityOptions} />
      <Textarea label="Notes" bind:value={notes} rows={3} />
    </div>
    <div class="space-y-4">
      <SectionHeader title="Selection" />
      <Checkbox label="Mark as done" bind:checked={done} />
      <Switch label="Announce new messages" bind:checked={announce} />
      <div class="flex items-center gap-3 text-sm text-text-muted">
        <Spinner label="Loading preview" />
        <span>Shortcut</span>
        <Kbd>/</Kbd>
        <Kbd>Ctrl K</Kbd>
      </div>
    </div>
  </section>

  <Separator />

  <section class="space-y-3">
    <SectionHeader title="Badges and avatars" />
    <div class="flex flex-wrap items-center gap-3">
      <Badge>Neutral</Badge>
      <Badge tone="success">Done</Badge>
      <Badge tone="warning">Warning</Badge>
      <Badge tone="danger">Blocked</Badge>
      <Badge tone="info">Info</Badge>
    </div>
    <div class="flex flex-wrap items-end gap-3">
      <Avatar name="Ada Lovelace" size={20} />
      <Avatar name="Ada Lovelace" size={24} />
      <Avatar name="Ada Lovelace" size={28} />
      <Avatar name="Ada Lovelace" size={36} presence="online" />
      <Avatar name="Grace Hopper" size={40} presence="away" />
      <Avatar name="Alan Turing" size={40} presence="offline" />
    </div>
  </section>

  <section class="grid gap-4 md:grid-cols-2">
    <div class="space-y-2">
      <SectionHeader title="Rows" />
      <ListRow href="/dev/ui" current>
        <Hash size={16} aria-hidden="true" />
        Selected row
      </ListRow>
      <ListRow href="/dev/ui">
        <Folder size={16} aria-hidden="true" />
        Default row
      </ListRow>
    </div>
    <div class="space-y-3">
      <SectionHeader title="Progress and loading" />
      <ProgressBar value={64} label="Project progress" />
      <div class="space-y-2">
        <Skeleton class="h-4 w-48" />
        <Skeleton class="h-4 w-32" />
      </div>
      <Toast message="Changes saved." tone="success" />
    </div>
  </section>

  <section class="space-y-3">
    <SectionHeader title="Tabs" />
    <Tabs bind:value={tab} items={tabItems} />
  </section>

  <section class="space-y-3">
    <SectionHeader title="Overlays" />
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onclick={() => (dialogOpen = true)}>Open dialog</Button>
      <Button variant="secondary" onclick={() => (sheetOpen = true)}>Open sheet</Button>
      <Popover label="Filters" bind:open={popoverOpen}>
        {#snippet trigger()}Filter{/snippet}
        <p class="text-sm text-text">Popover content with a filter control.</p>
        <div class="mt-3">
          <Checkbox label="Only my tasks" checked />
        </div>
      </Popover>
      <DropdownMenu
        label="Actions"
        items={[{ label: 'Rename' }, { label: 'Move to…' }, { label: 'Delete', disabled: true }]}
      />
      <Tooltip content="Search all work">
        <span class="rounded-md px-2 py-1 text-sm text-text-muted">Hover me</span>
      </Tooltip>
    </div>
  </section>

  <section class="space-y-3">
    <SectionHeader title="Empty state" />
    <EmptyState title="No projects yet" description="Create a project to start tracking work.">
      {#snippet icon()}<Inbox size={40} aria-hidden="true" />{/snippet}
      {#snippet action()}<Button size="sm">New project</Button>{/snippet}
    </EmptyState>
  </section>
</div>

<Dialog bind:open={dialogOpen} title="Rename project" description="Choose a new name.">
  <Input label="Project name" value="Collab" />
  <div class="mt-4 flex justify-end gap-2">
    <Button variant="secondary" onclick={() => (dialogOpen = false)}>Cancel</Button>
    <Button onclick={() => (dialogOpen = false)}>Save</Button>
  </div>
</Dialog>

<Sheet bind:open={sheetOpen} title="Filters">
  <Checkbox label="Only my tasks" checked />
</Sheet>
