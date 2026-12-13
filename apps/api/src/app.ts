import { APP_NAME, AppError } from '@collab/shared';
import { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from './env';
import { bodyLimit } from './middleware/body-limit';
import { resolveConfig } from './middleware/config';
import { csrf } from './middleware/csrf';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { structuredLogger } from './middleware/logger';
import { requestId } from './middleware/request-id';
import { securityHeaders } from './middleware/security-headers';
import { routeRegistrars } from './routes';
import { registerTestSupportRoutes } from './test-support';

const api = new OpenAPIHono<AppEnv>({
  defaultHook: (result) => {
    if (!result.success) {
      throw result.error;
    }
  },
});

export const app = new OpenAPIHono<AppEnv>({
  defaultHook: (result) => {
    if (!result.success) {
      throw result.error;
    }
  },
});

app.use('*', requestId());
app.use('*', securityHeaders());
app.use('*', structuredLogger());
app.use('*', resolveConfig());
app.use('/api/*', csrf());
app.use('*', bodyLimit());

for (const register of routeRegistrars) {
  register(api);
}

if (__TEST_SUPPORT__) {
  // Development/test only; the production build folds this branch away.
  registerTestSupportRoutes(api);
}

app.route('/api/v1', api);

/** Static OpenAPI metadata shared by the live document and the snapshot script. */
export const openApiDocumentConfig = {
  openapi: '3.1.0',
  info: { title: `${APP_NAME} API`, version: '0.1.0' },
};

app.get('/api/v1/openapi.json', (c) => {
  if (c.env.ENVIRONMENT === 'production') {
    throw new AppError('not_found');
  }
  return c.json(app.getOpenAPI31Document(openApiDocumentConfig));
});

app.onError(errorHandler);
app.notFound(notFoundHandler);

export type AppType = typeof app;
