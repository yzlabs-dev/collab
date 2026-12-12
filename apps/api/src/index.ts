import { app } from './app';
import { cronHandlers } from './cron';
import type { Env } from './env';
import { queueHandlers } from './queues';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return app.fetch(request, env, ctx);
    }
    // Static assets are wired in T007. Until then, non-API paths are not served.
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
