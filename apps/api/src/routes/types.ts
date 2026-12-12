import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../env';

export type ApiApp = OpenAPIHono<AppEnv>;
export type RouteRegistrar = (app: ApiApp) => void;
