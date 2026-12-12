import { registerActivityRoutes } from './activity';
import { registerAdminInviteRoutes } from './admin-invites';
import { registerAdminUserRoutes } from './admin-users';
import { registerGoogleAuthRoutes } from './auth-google';
import { registerCalendarRoutes } from './calendar';
import { registerHealthRoutes } from './health';
import { registerInviteRoutes } from './invites';
import { registerMeRoutes } from './me';
import { registerMilestoneRoutes } from './milestones';
import { registerChannelRoutes } from './channels';
import { registerCommandRoutes } from './commands';
import { registerMessageRoutes } from './messages';
import { registerMentionRoutes } from './mentions';
import { registerCommentRoutes } from './taskComments';
import { registerTaskRoutes } from './tasks';
import { registerTodoRoutes } from './todos';
import { registerProjectRoutes } from './projects';
import { registerMeSessionRoutes } from './me-sessions';
import { registerDocumentRoutes } from './documents';
import { registerFileRoutes } from './files';
import { registerFolderRoutes } from './folders';
import { registerNoteRoutes } from './notes';
import { registerSearchRoutes } from './search';
import { registerNotificationRoutes } from './notifications';
import { registerPollRoutes } from './polls';
import { registerPushRoutes } from './push';
import { registerReminderRoutes } from './reminders';
import { registerUserRoutes } from './users';
import { registerWebSocketRoutes } from './ws';
import type { RouteRegistrar } from './types';

/**
 * Route registry. Later tasks append their registrar here; `app.ts` iterates
 * this array, so adding a resource stays a one-line change.
 */
export const routeRegistrars: RouteRegistrar[] = [
  registerHealthRoutes,
  registerActivityRoutes,
  registerInviteRoutes,
  registerGoogleAuthRoutes,
  registerMeRoutes,
  registerMeSessionRoutes,
  registerProjectRoutes,
  registerMilestoneRoutes,
  registerCalendarRoutes,
  registerTaskRoutes,
  registerTodoRoutes,
  registerCommentRoutes,
  registerFolderRoutes,
  registerNoteRoutes,
  registerSearchRoutes,
  registerFileRoutes,
  registerDocumentRoutes,
  registerChannelRoutes,
  registerCommandRoutes,
  registerMessageRoutes,
  registerMentionRoutes,
  registerNotificationRoutes,
  registerPushRoutes,
  registerPollRoutes,
  registerReminderRoutes,
  registerUserRoutes,
  registerAdminUserRoutes,
  registerAdminInviteRoutes,
  registerWebSocketRoutes,
];

export type { RouteRegistrar } from './types';
