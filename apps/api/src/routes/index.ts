import { registerHealthRoutes } from './health';
import type { RouteRegistrar } from './types';

/**
 * Route registry. Later tasks append their registrar here; `app.ts` iterates
 * this array, so adding a resource stays a one-line change.
 */
export const routeRegistrars: RouteRegistrar[] = [registerHealthRoutes];

export type { RouteRegistrar } from './types';
