import { BLOCK_ITEMS, filterSlashItems, SLASH_ITEMS } from '$lib/features/notes/editor/slash-items';
import { describe, expect, it } from 'vitest';

describe('slash menu items', () => {
  it('offers every block the old toolbar could create', () => {
    const labels = SLASH_ITEMS.map((item) => item.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Text',
        'Heading 1',
        'Heading 2',
        'Heading 3',
        'Bulleted list',
        'Numbered list',
        'To-do list',
        'Quote',
        'Code block',
        'Divider',
        'Table',
      ]),
    );
  });

  it('filters by label and keyword, case-insensitively', () => {
    expect(filterSlashItems('HEAD').map((item) => item.label)).toEqual([
      'Heading 1',
      'Heading 2',
      'Heading 3',
    ]);
    expect(filterSlashItems('todo').map((item) => item.label)).toEqual(['To-do list']);
    expect(filterSlashItems('checklist').map((item) => item.label)).toEqual(['To-do list']);
    expect(filterSlashItems('table').map((item) => item.label)).toEqual(['Table']);
    expect(filterSlashItems('zzz')).toEqual([]);
    expect(filterSlashItems('')).toHaveLength(SLASH_ITEMS.length);
  });

  it('keeps block-type targets for the selection toolbar', () => {
    const ids = BLOCK_ITEMS.map((item) => item.id);
    expect(ids).toContain('paragraph');
    expect(ids).toContain('heading-2');
    expect(ids).toContain('bullet-list');
    expect(ids).toContain('task-list');
    expect(ids).not.toContain('table');
    expect(ids).not.toContain('divider');
  });
});
