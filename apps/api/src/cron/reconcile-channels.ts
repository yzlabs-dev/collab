import { createDb } from '../db/client';
import { projects } from '../db/schema';
import type { Env } from '../env';
import { syncProjectMembership, type ProjectMembershipSync } from '../services/channels';

export interface ChannelReconcileResult extends ProjectMembershipSync {
  projects: number;
}

/**
 * Daily drift repair between `project_members` and `channel_members`: every
 * project channel and project-parented side chat is recomputed from its
 * audience. Logs only counts, never member identities.
 */
export async function reconcileChannels(env: Env): Promise<ChannelReconcileResult> {
  const db = createDb(env.DB);
  const rows = await db.select({ id: projects.id }).from(projects);

  const total: ChannelReconcileResult = {
    projects: rows.length,
    channels: 0,
    added: 0,
    removed: 0,
  };
  for (const project of rows) {
    const result = await syncProjectMembership(env, project.id);
    total.channels += result.channels;
    total.added += result.added;
    total.removed += result.removed;
  }

  console.log(
    JSON.stringify({
      event: 'channels_reconciled',
      projects: total.projects,
      channels: total.channels,
      added: total.added,
      removed: total.removed,
    }),
  );
  return total;
}
