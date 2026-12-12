import { FileDto } from '@collab/shared';
import { createRoute, z } from '@hono/zod-openapi';
import { auth } from '../middleware/auth';
import { rateLimits } from '../middleware/rateLimit';
import { createUnattachedFile, serveFile, uploadMultipart } from '../services/files';
import type { RouteRegistrar } from './types';

const FileSchema = z.object(FileDto.shape).openapi('FileDto');
const IdParam = z.object({ id: z.string().min(1) });

const uploadRoute = createRoute({
  method: 'post',
  path: '/files',
  tags: ['files'],
  summary: 'Upload an unattached file for a chat attachment',
  description:
    'multipart/form-data with a single `file` part. The file stays readable only by the uploader until T048 attaches it to a message.',
  responses: {
    201: { description: 'Created', content: { 'application/json': { schema: FileSchema } } },
  },
});

const downloadRoute = createRoute({
  method: 'get',
  path: '/files/{id}/download',
  tags: ['files'],
  summary: 'Download a file the actor may read',
  request: { params: IdParam },
  responses: { 200: { description: 'File bytes' } },
});

const previewRoute = createRoute({
  method: 'get',
  path: '/files/{id}/preview',
  tags: ['files'],
  summary: 'Preview a safe file type inline',
  request: { params: IdParam },
  responses: { 200: { description: 'File bytes' } },
});

export const registerFileRoutes: RouteRegistrar = (app) => {
  app.use('/files', auth());
  app.use('/files/*', auth());
  app.on('POST', '/files', rateLimits.upload);

  app.openapi(uploadRoute, async (c) => {
    const upload = await uploadMultipart(c.env, c.req.raw);
    return c.json(await createUnattachedFile(c.env, c.var.user, upload), 201);
  });

  app.openapi(downloadRoute, async (c) => {
    const response = await serveFile(c.env, c.var.user, c.req.valid('param').id, false);
    c.header('Content-Security-Policy', "sandbox; default-src 'none'");
    return response;
  });

  app.openapi(previewRoute, async (c) => {
    const response = await serveFile(c.env, c.var.user, c.req.valid('param').id, true);
    c.header('Content-Security-Policy', "sandbox; default-src 'none'");
    return response;
  });
};
