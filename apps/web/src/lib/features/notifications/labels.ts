import type { NotificationType } from '@collab/shared';

export const notificationTypeLabels: Record<NotificationType, string> = {
  mention: 'Mentions',
  dm: 'Direct messages',
  'task.assigned': 'Task assigned',
  'task.commented': 'Task comments',
  'task.status_changed': 'Task status changes',
  'milestone.completed': 'Milestone completed',
  'project.member_added': 'Project member added',
  'event.invited': 'Calendar invites',
  'event.updated': 'Calendar event changes',
  'event.cancelled': 'Calendar event cancellations',
  'event.reminder': 'Event reminders',
  'reminder.due': 'Personal reminders',
  'invite.accepted': 'Invite accepted',
};

export interface NotificationTypeGroup {
  id: string;
  label: string;
  types: NotificationType[];
}

/** Order and grouping from `NOTIFICATIONS_AND_EVENTS.md` §8. */
export const notificationTypeGroups: NotificationTypeGroup[] = [
  {
    id: 'chat',
    label: 'Chat',
    types: ['mention', 'dm'],
  },
  {
    id: 'tasks',
    label: 'Tasks',
    types: ['task.assigned', 'task.commented', 'task.status_changed', 'milestone.completed'],
  },
  {
    id: 'calendar',
    label: 'Calendar',
    types: ['event.invited', 'event.updated', 'event.cancelled'],
  },
  {
    id: 'reminders',
    label: 'Reminders',
    types: ['event.reminder', 'reminder.due'],
  },
  {
    id: 'admin',
    label: 'Admin',
    types: ['project.member_added', 'invite.accepted'],
  },
];

export function notificationTypeLabel(type: NotificationType): string {
  return notificationTypeLabels[type];
}

export function isReminderNotification(type: NotificationType): boolean {
  return type === 'event.reminder' || type === 'reminder.due';
}

export function reminderActionLabel(type: NotificationType): string {
  return type === 'reminder.due' ? 'Done' : 'Dismiss';
}
