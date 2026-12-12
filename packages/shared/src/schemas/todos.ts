import { z } from 'zod';
import { DateOnly } from './common';

const TodoText = z.string().trim().min(1).max(2000);

export const CreateTodoInput = z.object({
  text: TodoText,
  taskId: z.string().min(1).optional(),
  dueDate: DateOnly.optional(),
});
export type CreateTodoInput = z.infer<typeof CreateTodoInput>;

export const UpdateTodoInput = z
  .object({
    text: TodoText.optional(),
    done: z.boolean().optional(),
    dueDate: DateOnly.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateTodoInput = z.infer<typeof UpdateTodoInput>;

export const MoveTodoInput = z.object({
  afterId: z.string().min(1).nullable(),
});
export type MoveTodoInput = z.infer<typeof MoveTodoInput>;

export const TodoListQuery = z.object({
  taskId: z.string().min(1).optional(),
  standalone: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => value === true || value === 'true')
    .optional(),
  done: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => value === true || value === 'true')
    .optional(),
});
export type TodoListQuery = z.infer<typeof TodoListQuery>;

export const TodoDto = z.object({
  id: z.string().min(1),
  task: z.object({ id: z.string().min(1), title: z.string() }).nullable(),
  text: z.string(),
  done: z.boolean(),
  dueDate: z.string().nullable(),
  position: z.string().min(1),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  doneAt: z.number().int().nullable(),
});
export type TodoDto = z.infer<typeof TodoDto>;

export const TodoListDto = z.object({
  items: z.array(TodoDto),
});
export type TodoListDto = z.infer<typeof TodoListDto>;
