import { registerAdminInviteRoutes } from './admin-invites';
import { registerGoogleAuthRoutes } from './auth-google';
import { registerHealthRoutes } from './health';
import { registerInviteRoutes } from './invites';
import type { RouteRegistrar } from './types';

/**
 * Route registry. Later tasks append their registrar here; `app.ts` iterates
 * this array, so adding a resource stays a one-line change.
 */
export const routeRegistrars: RouteRegistrar[] = [
  registerHealthRoutes,
  registerInviteRoutes,
  registerGoogleAuthRoutes,
  registerAdminInviteRoutes,
];

export type { RouteRegistrar } from './types';
