import {
  AppError,
  CreateNoteInput,
  NoteDto,
  NoteListDto,
  NoteListQuery,
  UpdateNoteInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import {
  createNote,
  deleteNote,
  getNote,
  listNotes,
  publishNote,
  updateNote,
} from '../services/notes';
import type { RouteRegistrar } from './types';

const NoteSchema = z.object(NoteDto.shape).openapi('NoteDto');
const NoteListSchema = z.object(NoteListDto.shape).openapi('NoteListDto');
const CreateNoteBody = z.object(CreateNoteInput.shape).openapi('CreateNoteInput');
const UpdateNoteBody = z.object(UpdateNoteInput.shape).openapi('UpdateNoteInput');
const IdParam = z.object({ id: z.string().min(1) });

const RawListQuery = z.object({
  scope: z.enum(['personal', 'project']),
  projectId: z.string().optional(),
  folderId: z.string().optional(),
  root: z.string().optional(),
  q: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.string().optional(),
});

function parseListQuery(raw: z.infer<typeof RawListQuery>): NoteListQuery {
  if (raw.root !== undefined && raw.root !== 'true' && raw.root !== 'false') {
    throw new AppError('validation_failed', 'root must be true or false', { field: 'root' });
  }
  return NoteListQuery.parse({
    scope: raw.scope,
    projectId: raw.projectId,
    folderId: raw.folderId,
    root: raw.root === undefined ? undefined : raw.root === 'true',
    q: raw.q,
    cursor: raw.cursor,
    limit: raw.limit === undefined ? undefined : Number(raw.limit),
  });
}

const listRoute = createRoute({
  method: 'get',
  path: '/notes',
  tags: ['notes'],
  summary: 'List note metadata for a scope',
  request: { query: RawListQuery },
  responses: {
    200: { description: 'Notes', content: { 'application/json': { schema: NoteListSchema } } },
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/notes',
  tags: ['notes'],
  summary: 'Create a project or personal note',
  request: { body: { content: { 'application/json': { schema: CreateNoteBody } } } },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: NoteSchema } } },
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/notes/{id}',
  tags: ['notes'],
  summary: 'Get a note with its Markdown body',
  request: { params: IdParam },
  responses: {
    200: { description: 'Note', content: { 'application/json': { schema: NoteSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/notes/{id}',
  tags: ['notes'],
  summary: 'Update a note with optimistic versioning',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateNoteBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: NoteSchema } } },
  },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/notes/{id}/publish',
  tags: ['notes'],
  summary: 'Publish a private note as public (author only)',
  request: { params: IdParam },
  responses: {
    200: { description: 'Published', content: { 'application/json': { schema: NoteSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/notes/{id}',
  tags: ['notes'],
  summary: 'Soft delete a note',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

export const registerNoteRoutes: RouteRegistrar = (app) => {
  app.use('/notes', auth());
  app.use('/notes/*', auth());

  app.openapi(listRoute, async (c) => {
    const query = parseListQuery(c.req.valid('query'));
    return c.json(await listNotes(c.env, c.var.user, query), 200);
  });

  app.openapi(createRouteDef, async (c) => {
    return c.json(await createNote(c.env, c.executionCtx, c.var.user, c.req.valid('json')), 201);
  });

  app.openapi(getRoute, async (c) => {
    return c.json(await getNote(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(updateRoute, async (c) => {
    const updated = await updateNote(
      c.env,
      c.executionCtx,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  });

  app.openapi(publishRoute, async (c) => {
    return c.json(
      await publishNote(c.env, c.executionCtx, c.var.user, c.req.valid('param').id),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteNote(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });
};
