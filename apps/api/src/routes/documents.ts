import {
  AppError,
  DocumentDto,
  DocumentListDto,
  DocumentListQuery,
  UpdateDocumentInput,
} from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { rateLimits } from '../middleware/rateLimit';
import {
  createDocument,
  deleteDocument,
  getDocument,
  listDocuments,
  publishDocument,
  serveDocument,
  updateDocument,
} from '../services/documents';
import { uploadMultipart } from '../services/files';
import type { RouteRegistrar } from './types';

const DocumentSchema = z.object(DocumentDto.shape).openapi('DocumentDto');
const DocumentListSchema = z.object(DocumentListDto.shape).openapi('DocumentListDto');
const UpdateDocumentBody = z.object(UpdateDocumentInput.shape).openapi('UpdateDocumentInput');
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

function parseListQuery(raw: z.infer<typeof RawListQuery>): DocumentListQuery {
  if (raw.root !== undefined && raw.root !== 'true' && raw.root !== 'false') {
    throw new AppError('validation_failed', 'root must be true or false', { field: 'root' });
  }
  return DocumentListQuery.parse({
    scope: raw.scope,
    projectId: raw.projectId,
    folderId: raw.folderId,
    root: raw.root === undefined ? undefined : raw.root === 'true',
    q: raw.q,
    cursor: raw.cursor,
    limit: raw.limit === undefined ? undefined : Number(raw.limit),
  });
}

const createRouteDef = createRoute({
  method: 'post',
  path: '/documents',
  tags: ['documents'],
  summary: 'Upload a document',
  description:
    'multipart/form-data with a `file` part and optional `projectId`, `folderId`, `visibility` and `name` fields. Personal documents are always private.',
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: DocumentSchema } } },
  },
});

const listRoute = createRoute({
  method: 'get',
  path: '/documents',
  tags: ['documents'],
  summary: 'List document metadata for a scope',
  request: { query: RawListQuery },
  responses: {
    200: {
      description: 'Documents',
      content: { 'application/json': { schema: DocumentListSchema } },
    },
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/documents/{id}',
  tags: ['documents'],
  summary: 'Get document metadata',
  request: { params: IdParam },
  responses: {
    200: { description: 'Document', content: { 'application/json': { schema: DocumentSchema } } },
  },
});

const downloadRoute = createRoute({
  method: 'get',
  path: '/documents/{id}/download',
  tags: ['documents'],
  summary: 'Download a document as an attachment',
  request: { params: IdParam },
  responses: { 200: { description: 'File bytes' } },
});

const previewRoute = createRoute({
  method: 'get',
  path: '/documents/{id}/preview',
  tags: ['documents'],
  summary: 'Preview a safe document type inline',
  request: { params: IdParam },
  responses: { 200: { description: 'File bytes' } },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/documents/{id}',
  tags: ['documents'],
  summary: 'Rename or move a document',
  request: {
    params: IdParam,
    body: { content: { 'application/json': { schema: UpdateDocumentBody } } },
  },
  responses: {
    200: { description: 'Updated', content: { 'application/json': { schema: DocumentSchema } } },
  },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/documents/{id}/publish',
  tags: ['documents'],
  summary: 'Publish a private document as public (author only)',
  request: { params: IdParam },
  responses: {
    200: { description: 'Published', content: { 'application/json': { schema: DocumentSchema } } },
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/documents/{id}',
  tags: ['documents'],
  summary: 'Soft delete a document',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' } },
});

export const registerDocumentRoutes: RouteRegistrar = (app) => {
  app.use('/documents', auth());
  app.use('/documents/*', auth());
  app.on('POST', '/documents', rateLimits.upload);

  app.openapi(createRouteDef, async (c) => {
    const upload = await uploadMultipart(c.env, c.req.raw);
    return c.json(await createDocument(c.env, c.executionCtx, c.var.user, upload), 201);
  });

  app.openapi(listRoute, async (c) => {
    const query = parseListQuery(c.req.valid('query'));
    return c.json(await listDocuments(c.env, c.var.user, query), 200);
  });

  app.openapi(getRoute, async (c) => {
    return c.json(await getDocument(c.env, c.var.user, c.req.valid('param').id), 200);
  });

  app.openapi(downloadRoute, async (c) => {
    const response = await serveDocument(c.env, c.var.user, c.req.valid('param').id, false);
    c.header('Content-Security-Policy', "sandbox; default-src 'none'");
    return response;
  });

  app.openapi(previewRoute, async (c) => {
    const response = await serveDocument(c.env, c.var.user, c.req.valid('param').id, true);
    c.header('Content-Security-Policy', "sandbox; default-src 'none'");
    return response;
  });

  app.openapi(updateRoute, async (c) => {
    const updated = await updateDocument(
      c.env,
      c.var.user,
      c.req.valid('param').id,
      c.req.valid('json'),
    );
    return c.json(updated, 200);
  });

  app.openapi(publishRoute, async (c) => {
    return c.json(
      await publishDocument(c.env, c.executionCtx, c.var.user, c.req.valid('param').id),
      200,
    );
  });

  app.openapi(deleteRoute, async (c) => {
    await deleteDocument(c.env, c.var.user, c.req.valid('param').id);
    return c.body(null, 204);
  });
};
