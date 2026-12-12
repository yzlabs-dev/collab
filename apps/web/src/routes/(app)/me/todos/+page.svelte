<!--
  My todos: standalone private todos plus task-attached todos grouped by task.
  Keyboard: native add/check/delete; up/down buttons provide reordering without drag.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { groupTodosByTask, loadMyTodos } from '$lib/features/personal/api';
  import { tasksApi } from '$lib/features/tasks/api';
  import { formatDateOnly, isOverdue } from '$lib/features/tasks/labels';
  import type { TodoDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { Lock } from 'lucide-svelte';

  let standalone = $state<TodoDto[]>([]);
  let fromTasks = $state<TodoDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let text = $state('');
  let dueDate = $state('');
  let adding = $state(false);
  let busy = $state<string | null>(null);
  let message = $state('');

  const taskGroups = $derived(groupTodosByTask(fromTasks));
  const openCount = $derived([...standalone, ...fromTasks].filter((todo) => !todo.done).length);
  let loaded = false;

  $effect(() => {
    if (!loaded) {
      loaded = true;
      void load();
    }
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      const groups = await loadMyTodos();
      standalone = groups.standalone;
      fromTasks = groups.fromTasks;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load your todos.';
    } finally {
      loading = false;
    }
  }

  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const value = text.trim();
    if (!value || adding) return;
    adding = true;
    error = '';
    try {
      const created = await tasksApi.addStandaloneTodo(value, dueDate || null);
      standalone = [...standalone, created];
      text = '';
      message = `Added todo “${created.text}”.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not add that todo.';
    } finally {
      adding = false;
    }
  }

  async function toggle(todo: TodoDto): Promise<void> {
    busy = todo.id;
    error = '';
    const previous = todo.task ? fromTasks : standalone;
    const apply = (items: TodoDto[]) =>
      items.map((item) => (item.id === todo.id ? { ...item, done: !item.done } : item));
    if (todo.task) fromTasks = apply(fromTasks);
    else standalone = apply(standalone);
    try {
      const updated = await tasksApi.updateTodo(todo.id, { done: !todo.done });
      if (todo.task) fromTasks = fromTasks.map((item) => (item.id === updated.id ? updated : item));
      else standalone = standalone.map((item) => (item.id === updated.id ? updated : item));
      message = `${updated.text} ${updated.done ? 'completed' : 'reopened'}.`;
    } catch (cause) {
      if (todo.task) fromTasks = previous;
      else standalone = previous;
      error = cause instanceof Error ? cause.message : 'Could not update that todo.';
    } finally {
      busy = null;
    }
  }

  async function reorder(todo: TodoDto, direction: -1 | 1): Promise<void> {
    const list = todo.task ? fromTasks : standalone;
    const siblings = list.filter((item) => item.task?.id === todo.task?.id);
    const index = siblings.findIndex((item) => item.id === todo.id);
    const target = index + direction;
    if (target < 0 || target >= siblings.length) return;
    const final = [...siblings];
    final.splice(index, 1);
    final.splice(target, 0, todo);
    const afterId = target === 0 ? null : (final[target - 1]?.id ?? null);
    busy = todo.id;
    error = '';
    try {
      await tasksApi.moveTodo(todo.id, { afterId });
      const groups = await loadMyTodos();
      standalone = groups.standalone;
      fromTasks = groups.fromTasks;
      message = `${todo.text} moved to position ${target + 1} of ${final.length}.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not reorder that todo.';
    } finally {
      busy = null;
    }
  }

  async function remove(todo: TodoDto): Promise<void> {
    busy = todo.id;
    error = '';
    try {
      await tasksApi.removeTodo(todo.id);
      if (todo.task) fromTasks = fromTasks.filter((item) => item.id !== todo.id);
      else standalone = standalone.filter((item) => item.id !== todo.id);
      message = `Deleted todo “${todo.text}”.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not delete that todo.';
    } finally {
      busy = null;
    }
  }
</script>

<svelte:head>
  <title>My todos · collab</title>
</svelte:head>

<div class="space-y-5">
  <header class="space-y-1">
    <h1 class="text-2xl font-semibold">My todos</h1>
    <p class="text-sm text-text-muted">{openCount} open {openCount === 1 ? 'todo' : 'todos'}.</p>
  </header>

  <Toast {message} />

  <section class="rounded-lg border border-border bg-surface p-4" aria-labelledby="add-heading">
    <h2 id="add-heading" class="text-sm font-semibold">Add a todo</h2>
    <form class="mt-2 flex flex-wrap items-end gap-2" onsubmit={(event) => void add(event)}>
      <div class="min-w-48 flex-1">
        <Input label="Todo text" bind:value={text} maxlength={2000} />
      </div>
      <div>
        <Input label="Due date" type="date" bind:value={dueDate} />
      </div>
      <Button type="submit" loading={adding} disabled={!text.trim()}>Add todo</Button>
    </form>
    <p class="mt-2 flex items-center gap-1 text-xs text-text-muted">
      <Lock size={12} aria-hidden="true" />
      Todos are private to you, even when attached to a shared task.
    </p>
  </section>

  {#if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
    <Button variant="secondary" onclick={() => void load()}>Try again</Button>
  {:else if loading}
    <div role="status" aria-busy="true" aria-label="Loading my todos" class="space-y-3">
      <Skeleton class="h-24 w-full" />
      <Skeleton class="h-24 w-full" />
    </div>
  {:else}
    <section aria-labelledby="standalone-heading">
      <h2 id="standalone-heading" class="text-lg font-semibold">Standalone</h2>
      {#if standalone.length === 0}
        <p class="mt-2 text-sm text-text-muted">No standalone todos yet.</p>
      {:else}
        <ul
          class="mt-2 list-none divide-y divide-border rounded-lg border border-border bg-surface p-0"
        >
          {#each standalone as todo, index (todo.id)}
            <li class="flex flex-wrap items-center gap-2 p-3">
              <input
                type="checkbox"
                class="size-4 accent-accent"
                checked={todo.done}
                disabled={busy === todo.id}
                aria-label={`Mark ${todo.text} as ${todo.done ? 'not done' : 'done'}`}
                onchange={() => void toggle(todo)}
              />
              <span
                class="min-w-0 flex-1 text-sm {todo.done ? 'text-text-muted line-through' : ''}"
              >
                {todo.text}
              </span>
              {#if todo.dueDate}
                <span
                  class="text-xs {isOverdue(todo.dueDate) && !todo.done
                    ? 'font-medium text-danger'
                    : 'text-text-muted'}"
                >
                  {isOverdue(todo.dueDate) && !todo.done ? 'Overdue' : 'Due'}
                  {formatDateOnly(todo.dueDate)}
                </span>
              {/if}
              <div class="flex gap-1">
                <Button
                  variant="ghost"
                  disabled={busy === todo.id || index === 0}
                  aria-label={`Move ${todo.text} up`}
                  onclick={() => void reorder(todo, -1)}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy === todo.id || index === standalone.length - 1}
                  aria-label={`Move ${todo.text} down`}
                  onclick={() => void reorder(todo, 1)}
                >
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy === todo.id}
                  aria-label={`Delete ${todo.text}`}
                  onclick={() => void remove(todo)}
                >
                  Delete
                </Button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section aria-labelledby="from-tasks-heading">
      <h2 id="from-tasks-heading" class="text-lg font-semibold">From tasks</h2>
      {#if taskGroups.length === 0}
        <p class="mt-2 text-sm text-text-muted">No task todos yet.</p>
      {:else}
        <div class="mt-2 space-y-3">
          {#each taskGroups as group (group.task.id)}
            <section class="rounded-lg border border-border bg-surface p-4">
              <h3 class="text-sm font-semibold">
                <a
                  href={resolve('/(app)/me/tasks/[taskId]', { taskId: group.task.id })}
                  class="text-accent underline-offset-2 hover:underline"
                >
                  {group.task.title}
                </a>
              </h3>
              <ul class="mt-2 list-none divide-y divide-border p-0">
                {#each group.items as todo, index (todo.id)}
                  <li class="flex flex-wrap items-center gap-2 py-2">
                    <input
                      type="checkbox"
                      class="size-4 accent-accent"
                      checked={todo.done}
                      disabled={busy === todo.id}
                      aria-label={`Mark ${todo.text} as ${todo.done ? 'not done' : 'done'}`}
                      onchange={() => void toggle(todo)}
                    />
                    <span
                      class="min-w-0 flex-1 text-sm {todo.done
                        ? 'text-text-muted line-through'
                        : ''}"
                    >
                      {todo.text}
                    </span>
                    {#if todo.dueDate}
                      <span class="text-xs text-text-muted">{formatDateOnly(todo.dueDate)}</span>
                    {/if}
                    <div class="flex gap-1">
                      <Button
                        variant="ghost"
                        disabled={busy === todo.id || index === 0}
                        aria-label={`Move ${todo.text} up`}
                        onclick={() => void reorder(todo, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy === todo.id || index === group.items.length - 1}
                        aria-label={`Move ${todo.text} down`}
                        onclick={() => void reorder(todo, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy === todo.id}
                        aria-label={`Delete ${todo.text}`}
                        onclick={() => void remove(todo)}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</div>
