import { app } from './app';
import { applySecurityHeaders } from './middleware/security-headers';
import { cronHandlers } from './cron';
import type { Env } from './env';
import { queueHandlers } from './queues';

// Durable Object classes are referenced by name from wrangler.jsonc.
export { ChannelDO } from './do/ChannelDO';
export { UserDO } from './do/UserDO';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return app.fetch(request, env, ctx);
    }
    if (env.ASSETS) {
      // In production the assets layer serves these before the Worker is
      // invoked (run_worker_first is limited to /api/*). This fallback keeps
      // direct Worker invocations (tests, service bindings) working.
      const response = await env.ASSETS.fetch(request);
      return applySecurityHeaders(response, env.APP_ORIGIN);
    }

    return new Response('Not Found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  },

  async queue(batch, env, ctx): Promise<void> {
    const handler = queueHandlers[batch.queue];
    if (handler) {
      await handler(batch, env, ctx);
    }
  },

  async scheduled(controller, env, ctx): Promise<void> {
    const handler = cronHandlers[controller.cron];
    if (handler) {
      await handler(controller, env, ctx);
    }
  },
} satisfies ExportedHandler<Env>;
