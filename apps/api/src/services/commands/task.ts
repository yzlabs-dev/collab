import type { CommandResult, TaskCommandArgs } from '@collab/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { projectMembers, tasks } from '../../db/schema';
import { postSystemMessage } from '../messages';
import { createTask } from '../tasks';
import { defineCommandHandler, type CommandContext } from './types';

function withUsage(context: CommandContext, message: string): CommandResult {
  return { kind: 'ephemeral', text: `${message}\nUsage: ${context.command.usage}` };
}

/**
 * `/task` (`docs/REALTIME_CHAT.md` §7, D13):
 * - project channel, or a side chat whose parent task belongs to a project →
 *   public task in that project; the assignee must be a project member.
 * - anywhere else → private personal task for the invoker; assignees rejected.
 * The result is a server-authored system message `created <@task:ID>`.
 */
export const taskHandler = defineCommandHandler<TaskCommandArgs>(
  async (context, args): Promise<CommandResult> => {
    const { db, channel } = context;
    let projectId: string | null = channel.kind === 'project' ? channel.projectId : null;

    if (channel.kind === 'side' && channel.parentType === 'task' && channel.parentId) {
      const parent = await db
        .select({ projectId: tasks.projectId })
        .from(tasks)
        .where(and(eq(tasks.id, channel.parentId), isNull(tasks.deletedAt)))
        .get();
      if (!parent) {
        return withUsage(context, 'The task this side chat belongs to no longer exists.');
      }
      projectId = parent.projectId;
    }

    if (projectId && args.assigneeId) {
      const member = await db
        .select({ userId: projectMembers.userId })
        .from(projectMembers)
        .where(
          and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, args.assigneeId)),
        )
        .get();
      if (!member) {
        return withUsage(context, 'The mentioned assignee must be a member of this project.');
      }
    } else if (!projectId && args.assigneeId) {
      return withUsage(
        context,
        'This conversation creates a private personal task, so it cannot be assigned to someone else.',
      );
    }

    const task = await createTask(
      context.env,
      context.executionCtx,
      { id: context.actor.id, role: context.actor.role },
      {
        ...(projectId ? { projectId } : {}),
        title: args.title,
        description: '',
        status: 'todo',
        priority: args.priority ?? 'medium',
        assigneeId: args.assigneeId,
        dueDate: args.dueDate,
        visibility: projectId ? 'public' : 'private',
      },
    );

    const message = await postSystemMessage(context.env, context.actor.id, channel.id, {
      body: `created <@task:${task.id}>`,
      clientMsgId: context.clientMsgId,
    });
    return { kind: 'message', message };
  },
);
