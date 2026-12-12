<!--
  TaskTodos: the signed-in user's private checklist for one task.
  Keyboard: add/check/delete are native controls; up/down buttons reorder.
  Usage: <TaskTodos taskId={task.id} readOnly={false} />
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import { tasksApi } from './api';
  import { formatDateOnly } from './labels';
  import type { TodoDto } from '@collab/shared';

  export interface TaskTodosProps {
    taskId: string;
    readOnly?: boolean;
  }

  let { taskId, readOnly = false }: TaskTodosProps = $props();

  let todos = $state<TodoDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let newText = $state('');
  let newDue = $state('');
  let busy = $state<string | null>(null);
  let announcement = $state('');

  $effect(() => {
    if (taskId) void load();
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      todos = (await tasksApi.todos(taskId)).items;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load your todos.';
    } finally {
      loading = false;
    }
  }

  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const text = newText.trim();
    if (!text || readOnly) return;
    try {
      const created = await tasksApi.addTodo(taskId, text, newDue || null);
      todos = [...todos, created];
      newText = '';
      newDue = '';
      announcement = `Added todo ${created.text}.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not add that todo.';
    }
  }

  async function toggle(todo: TodoDto): Promise<void> {
    if (readOnly) return;
    busy = todo.id;
    const previous = todos;
    todos = todos.map((item) => (item.id === todo.id ? { ...item, done: !item.done } : item));
    try {
      const updated = await tasksApi.updateTodo(todo.id, { done: !todo.done });
      todos = todos.map((item) => (item.id === updated.id ? updated : item));
      announcement = `${updated.text} ${updated.done ? 'completed' : 'reopened'}.`;
    } catch (cause) {
      todos = previous;
      error = cause instanceof Error ? cause.message : 'Could not update that todo.';
    } finally {
      busy = null;
    }
  }

  async function move(todo: TodoDto, afterId: string | null): Promise<void> {
    if (readOnly) return;
    busy = todo.id;
    try {
      await tasksApi.moveTodo(todo.id, { afterId });
      todos = (await tasksApi.todos(taskId)).items;
      const index = todos.findIndex((item) => item.id === todo.id);
      announcement = `${todo.text} moved to position ${index + 1} of ${todos.length}.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not reorder that todo.';
    } finally {
      busy = null;
    }
  }

  async function remove(todo: TodoDto): Promise<void> {
    if (readOnly) return;
    busy = todo.id;
    try {
      await tasksApi.removeTodo(todo.id);
      todos = todos.filter((item) => item.id !== todo.id);
      announcement = `Deleted todo ${todo.text}.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not delete that todo.';
    } finally {
      busy = null;
    }
  }
</script>

<section aria-labelledby="todos-heading" class="space-y-3">
  <div>
    <h2 id="todos-heading" class="text-base font-semibold">Your todos</h2>
    <p class="text-xs text-text-muted">Only you can see these.</p>
  </div>

  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  {#if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
  {/if}

  {#if loading}
    <p class="text-sm text-text-muted">Loading todos…</p>
  {:else}
    {#if todos.length === 0}
      <p class="text-sm text-text-muted">No todos yet.</p>
    {:else}
      <ol class="list-none space-y-2 p-0">
        {#each todos as todo, index (todo.id)}
          <li class="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
            <input
              type="checkbox"
              checked={todo.done}
              disabled={readOnly || busy === todo.id}
              onchange={() => void toggle(todo)}
              aria-label={`Mark ${todo.text} as ${todo.done ? 'not done' : 'done'}`}
              class="size-5 accent-[var(--accent)]"
            />
            <span class="min-w-0 flex-1 text-sm" class:line-through={todo.done}>
              {todo.text}
              {#if todo.dueDate}
                <span class="ml-1 text-xs text-text-muted">
                  due {formatDateOnly(todo.dueDate)}
                </span>
              {/if}
            </span>
            {#if !readOnly}
              <span class="flex items-center gap-1">
                <Button
                  variant="ghost"
                  disabled={index === 0 || busy === todo.id}
                  onclick={() => void move(todo, index <= 1 ? null : (todos[index - 2]?.id ?? null))}
                  aria-label={`Move ${todo.text} up`}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  disabled={index === todos.length - 1 || busy === todo.id}
                  onclick={() => void move(todo, todos[index + 1]?.id ?? null)}
                  aria-label={`Move ${todo.text} down`}
                >
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy === todo.id}
                  onclick={() => void remove(todo)}
                  aria-label={`Delete todo ${todo.text}`}
                >
                  Delete
                </Button>
              </span>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}

    {#if !readOnly}
      <form class="flex flex-wrap items-end gap-2" onsubmit={(event) => void add(event)}>
        <div class="flex min-w-48 flex-1 flex-col gap-1">
          <label for="new-todo" class="text-sm font-medium">Add a todo</label>
          <input
            id="new-todo"
            bind:value={newText}
            maxlength={2000}
            class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          />
        </div>
        <div class="flex flex-col gap-1">
          <label for="new-todo-due" class="text-sm font-medium">Due</label>
          <input
            id="new-todo-due"
            type="date"
            bind:value={newDue}
            class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          />
        </div>
        <Button type="submit" variant="secondary">Add todo</Button>
      </form>
    {/if}
  {/if}
</section>
