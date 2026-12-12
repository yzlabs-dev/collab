import { CreateFolderInput, FolderDto, FolderKind, UpdateFolderInput } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { createFolder, deleteFolder, listFolders, updateFolder } from '../services/folders';
import type { RouteRegistrar } from './types';

const FolderSchema = z.object(FolderDto.shape).openapi('FolderDto');
const FolderListSchema = z.array(FolderSchema);
const CreateFolderBody = z.object(CreateFolderInput.shape).openapi('CreateFolderInput');
const UpdateFolderBody = z.object(UpdateFolderInput.shape).openapi('UpdateFolderInput');
const IdParam = z.object({ id: z.string().min(1) });

const ListQuery = z.object({
  kind: FolderKind,
  projectId: z.string().optional(),
});

const listRoute = createRoute({
  method: 'get',
  path: '/folders',
  tags: ['folders'],
  summary: 'List the folder tree for a kind and scope',
  request: { query: ListQuery },
  responses: {
    200: {
      description: 'Flat folder list ordered by parent then name',
      content: { 'application/json': { schema: FolderListSchema } },
    },
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/folders',
  tags: ['folders'],
  summary: 'Create a note or document folder',
  request: { body: { content: { 'application/json': { schema: CreateFolderBody } } } },
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: FolderSchema } } },
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/folders/{id}',
  tags: ['folders'],
  summary: 'Rename or move a folder',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateFolderBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: FolderSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/folders/{id}',
  tags: ['folders'],
  summary: 'Delete an empty folder',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

export const registerFolderRoutes: RouteRegistrar = (app) => {
  app.use('/folders', auth());
  app.use('/folders/*', auth());

  app.openapi(listRoute, async (c) => {
    const query = c.req.valid('query');
    return c.json(await listFolders(c.env, c.var.user, query), 200);
  });

  app.openapi(createRouteDef, async (c) => {
    return c.json(await createFolder(c.env, c.var.user, c.req.valid('json')), 201);
  });

  app.openapi(updateRoute, async (c) => {
    const updated = await updateFolder(
      c.env,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteFolder(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });
};
