import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_GROUP_WINDOW_MS,
  groupActivityItems,
  renderActivityGroupSummary,
  renderActivitySummary,
  type ActivityItemDto,
} from '../src/activity-feed';
import type { ActivityEventType } from '../src/schemas/activity';

const actor = { id: 'u-maria', name: 'Maria', avatarUrl: null };

function item(
  id: string,
  overrides: {
    type?: ActivityEventType;
    title?: string | undefined;
    createdAt?: number;
    actor?: ActivityItemDto['actor'];
    entityId?: string;
    entityType?: string;
  } = {},
): ActivityItemDto {
  const type = overrides.type ?? 'task.status_changed';
  const title = 'title' in overrides ? overrides.title : 'Roadmap';
  const entityType = overrides.entityType ?? 'task';
  return {
    id,
    type,
    actor: overrides.actor === undefined ? actor : overrides.actor,
    entity: {
      type: entityType,
      id: overrides.entityId ?? 't-1',
      ...(title === undefined ? {} : { title }),
    },
    createdAt: overrides.createdAt ?? Date.now(),
    summary: renderActivitySummary({
      type,
      actorName: actor.name,
      title,
      deleted: title === undefined && type.startsWith('task.'),
    }),
  };
}

describe('activity summaries', () => {
  it('names the entity when the viewer can read it', () => {
    expect(
      renderActivitySummary({
        type: 'task.status_changed',
        actorName: 'Maria',
        title: 'Roadmap',
      }),
    ).toBe("Maria changed the status of task 'Roadmap'");
  });

  it('uses a generic noun when the title is unavailable', () => {
    expect(
      renderActivitySummary({
        type: 'task.status_changed',
        actorName: 'Maria',
        title: null,
      }),
    ).toBe('Maria changed the status of a task');
  });

  it('hides deleted titles behind a generic phrase', () => {
    expect(
      renderActivitySummary({
        type: 'note.updated',
        actorName: 'Maria',
        title: 'Secret draft',
        deleted: true,
      }),
    ).toBe('Maria updated a deleted item');
  });

  it('covers personal and admin event phrasing', () => {
    expect(renderActivitySummary({ type: 'message.mention', actorName: 'Maria' })).toBe(
      'Maria mentioned you in a message',
    );
    expect(renderActivitySummary({ type: 'reminder.due' })).toBe('A reminder is due');
    expect(
      renderActivitySummary({
        type: 'user.role_changed',
        actorName: 'Ada',
        title: 'Maria',
      }),
    ).toBe('Ada changed the role of Maria');
  });
});

describe('activity grouping', () => {
  it('groups consecutive same-actor same-entity updates inside ten minutes', () => {
    const now = Date.now();
    const items = [
      item('e4', { createdAt: now }),
      item('e3', { createdAt: now - 60_000 }),
      item('e2', { createdAt: now - 120_000 }),
      item('e1', { createdAt: now - 180_000 }),
    ];

    const groups = groupActivityItems(items);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.count).toBe(4);
    expect(groups[0]!.id).toBe('e4');
    expect(groups[0]!.summary).toBe("Maria updated 'Roadmap' 4 times");
    expect(renderActivityGroupSummary(items)).toBe("Maria updated 'Roadmap' 4 times");
  });

  it('splits on a different actor, different entity or a wider window', () => {
    const now = Date.now();
    const otherActor = { id: 'u-ada', name: 'Ada', avatarUrl: null };
    const items = [
      item('e5', { createdAt: now }),
      item('e4', { createdAt: now - 60_000 }),
      item('e3', { createdAt: now - 120_000, actor: otherActor }),
      item('e2', { createdAt: now - 180_000, entityId: 't-2' }),
      item('e1', { createdAt: now - ACTIVITY_GROUP_WINDOW_MS - 240_000 }),
    ];

    const groups = groupActivityItems(items);
    expect(groups.map((group) => group.count)).toEqual([2, 1, 1, 1]);
    expect(groups.map((group) => group.id)).toEqual(['e5', 'e3', 'e2', 'e1']);
  });

  it('keeps a single item summary verbatim', () => {
    const [entry] = [item('e1')];
    const groups = groupActivityItems([entry!]);
    expect(groups[0]!.summary).toBe(entry!.summary);
  });
});
