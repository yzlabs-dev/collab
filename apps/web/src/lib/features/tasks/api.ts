import { apiJson, apiVoid } from '$lib/api/json';
import type {
  CommentDto,
  CommentListDto,
  CreateCommentInput,
  CreateTaskInput,
  MoveTaskInput,
  MoveTodoInput,
  TaskDto,
  TaskListDto,
  TodoDto,
  TodoListDto,
  UpdateCommentInput,
  UpdateTaskInput,
  UpdateTodoInput,
} from '@collab/shared';

const base = '/api/v1';

export interface TaskFilters {
  projectId?: string;
  assigneeId?: string;
  priority?: string[];
  milestoneId?: string;
  q?: string;
  privateOnly?: boolean;
  view?: 'board';
  status?: string[];
  cursor?: string;
  limit?: number;
}

export function taskListPath(filters: TaskFilters): string {
  const params = new URLSearchParams();
  if (filters.projectId) params.set('projectId', filters.projectId);
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.milestoneId) params.set('milestoneId', filters.milestoneId);
  if (filters.q) params.set('q', filters.q);
  if (filters.status) for (const status of filters.status) params.append('status', status);
  if (filters.priority) for (const priority of filters.priority) params.append('priority', priority);
  if (filters.view) params.set('view', filters.view);
  if (filters.cursor) params.set('cursor', filters.cursor);
  if (filters.limit) params.set('limit', String(filters.limit));
  return `${base}/tasks?${params.toString()}`;
}

export const tasksApi = {
  list(filters: TaskFilters): Promise<TaskListDto> {
    return apiJson<TaskListDto>(taskListPath(filters));
  },
  get(id: string): Promise<TaskDto> {
    return apiJson<TaskDto>(`${base}/tasks/${id}`);
  },
  create(input: CreateTaskInput): Promise<TaskDto> {
    return apiJson<TaskDto>(`${base}/tasks`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  update(id: string, input: UpdateTaskInput): Promise<TaskDto> {
    return apiJson<TaskDto>(`${base}/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  move(id: string, input: MoveTaskInput): Promise<TaskDto> {
    return apiJson<TaskDto>(`${base}/tasks/${id}/move`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  publish(id: string): Promise<TaskDto> {
    return apiJson<TaskDto>(`${base}/tasks/${id}/publish`, { method: 'POST' });
  },
  remove(id: string): Promise<void> {
    return apiVoid(`${base}/tasks/${id}`, { method: 'DELETE' });
  },
  comments(taskId: string, cursor?: string): Promise<CommentListDto> {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return apiJson<CommentListDto>(`${base}/tasks/${taskId}/comments${query}`);
  },
  addComment(taskId: string, input: CreateCommentInput): Promise<CommentDto> {
    return apiJson<CommentDto>(`${base}/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateComment(id: string, input: UpdateCommentInput): Promise<CommentDto> {
    return apiJson<CommentDto>(`${base}/task-comments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  removeComment(id: string): Promise<void> {
    return apiVoid(`${base}/task-comments/${id}`, { method: 'DELETE' });
  },
  todos(taskId: string): Promise<TodoListDto> {
    return apiJson<TodoListDto>(`${base}/todos?taskId=${encodeURIComponent(taskId)}`);
  },
  addStandaloneTodo(text: string, dueDate?: string | null): Promise<TodoDto> {
    return apiJson<TodoDto>(`${base}/todos`, {
      method: 'POST',
      body: JSON.stringify({ text, ...(dueDate ? { dueDate } : {}) }),
    });
  },
  addTodo(taskId: string, text: string, dueDate?: string | null): Promise<TodoDto> {
    return apiJson<TodoDto>(`${base}/todos`, {
      method: 'POST',
      body: JSON.stringify({ text, taskId, ...(dueDate ? { dueDate } : {}) }),
    });
  },
  updateTodo(id: string, input: UpdateTodoInput): Promise<TodoDto> {
    return apiJson<TodoDto>(`${base}/todos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  moveTodo(id: string, input: MoveTodoInput): Promise<TodoDto> {
    return apiJson<TodoDto>(`${base}/todos/${id}/move`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  removeTodo(id: string): Promise<void> {
    return apiVoid(`${base}/todos/${id}`, { method: 'DELETE' });
  },
};
