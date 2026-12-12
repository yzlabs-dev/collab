import type { NotificationDto, NotificationType } from '@collab/shared';
import type { NotificationRow } from '../../db/schema';

/** Maps a persisted row to the shared DTO. */
export function toNotificationDto(row: NotificationRow): NotificationDto {
  // `type` is written only by the notification pipeline, from the shared union.
  const type = row.type as NotificationType;
  return {
    id: row.id,
    type,
    critical: row.critical,
    projectId: row.projectId,
    entityType: row.entityType,
    entityId: row.entityId,
    actorId: row.actorId,
    title: row.title,
    body: row.body,
    url: row.url,
    createdAt: row.createdAt,
    readAt: row.readAt,
    acknowledgedAt: row.acknowledgedAt,
  };
}
