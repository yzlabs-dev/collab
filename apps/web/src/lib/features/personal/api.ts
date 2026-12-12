import { apiJson } from '$lib/api/json';
import { projectsApi } from '$lib/features/projects/api';
import { tasksApi } from '$lib/features/tasks/api';
import type { MeProgressDto, ProjectDto, TaskDto, TodoDto } from '@collab/shared';

const base = '/api/v1';

/** Every task the actor can see that is assigned to them, plus their personal tasks. */
export async function loadMyTasks(): Promise<TaskDto[]> {
  const [assigned, personal] = await Promise.all([
    tasksApi.list({ projectId: '', assigneeId: 'me', limit: 200 }).catch(() => ({ items: [] })),
    apiJson<{ items: TaskDto[] }>(`${base}/tasks?scope=personal&limit=200`).catch(() => ({
      items: [],
    })),
  ]);
  const byId = new Map<string, TaskDto>();
  for (const task of [...personal.items, ...assigned.items]) byId.set(task.id, task);
  return [...byId.values()];
}

export function loadMyProgress(): Promise<MeProgressDto> {
  return apiJson<MeProgressDto>(`${base}/me/progress`);
}

export async function loadProjects(): Promise<ProjectDto[]> {
  return projectsApi.list(false);
}

export interface TodoGroups {
  standalone: TodoDto[];
  fromTasks: TodoDto[];
}

export async function loadMyTodos(): Promise<TodoGroups> {
  const [standalone, all] = await Promise.all([
    apiJson<{ items: TodoDto[] }>(`${base}/todos?standalone=true`),
    apiJson<{ items: TodoDto[] }>(`${base}/todos`),
  ]);
  return {
    standalone: standalone.items,
    fromTasks: all.items.filter((todo) => todo.task !== null),
  };
}

export function groupTodosByTask(
  todos: TodoDto[],
): { task: { id: string; title: string }; items: TodoDto[] }[] {
  const groups = new Map<string, { task: { id: string; title: string }; items: TodoDto[] }>();
  for (const todo of todos) {
    if (!todo.task) continue;
    const group = groups.get(todo.task.id) ?? { task: todo.task, items: [] };
    group.items.push(todo);
    groups.set(todo.task.id, group);
  }
  return [...groups.values()];
}
