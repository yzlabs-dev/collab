import type { ChainedCommands } from '@tiptap/core';
import {
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  SquareCode,
  Table,
  type IconProps,
} from 'lucide-svelte';
import type { SvelteComponentTyped } from 'svelte';

export interface SlashItem {
  id: string;
  label: string;
  description: string;
  /** Markdown shortcut shown on the right, when one exists. */
  hint?: string;
  keywords: string[];
  icon: typeof SvelteComponentTyped<IconProps>;
  run: (chain: ChainedCommands) => ChainedCommands;
}

/** Blocks offered by the slash menu, in display order. */
export const SLASH_ITEMS: readonly SlashItem[] = [
  {
    id: 'paragraph',
    label: 'Text',
    description: 'Plain paragraph',
    keywords: ['text', 'paragraph', 'body'],
    icon: Pilcrow,
    run: (chain) => chain.setParagraph(),
  },
  {
    id: 'heading-1',
    label: 'Heading 1',
    description: 'Large section title',
    hint: '#',
    keywords: ['heading', 'h1', 'title'],
    icon: Heading1,
    run: (chain) => chain.setHeading({ level: 1 }),
  },
  {
    id: 'heading-2',
    label: 'Heading 2',
    description: 'Medium section title',
    hint: '##',
    keywords: ['heading', 'h2', 'title'],
    icon: Heading2,
    run: (chain) => chain.setHeading({ level: 2 }),
  },
  {
    id: 'heading-3',
    label: 'Heading 3',
    description: 'Small section title',
    hint: '###',
    keywords: ['heading', 'h3', 'title'],
    icon: Heading3,
    run: (chain) => chain.setHeading({ level: 3 }),
  },
  {
    id: 'bullet-list',
    label: 'Bulleted list',
    description: 'Unordered list',
    hint: '-',
    keywords: ['bullet', 'list', 'unordered'],
    icon: List,
    run: (chain) => chain.toggleBulletList(),
  },
  {
    id: 'ordered-list',
    label: 'Numbered list',
    description: 'Ordered list',
    hint: '1.',
    keywords: ['numbered', 'ordered', 'list'],
    icon: ListOrdered,
    run: (chain) => chain.toggleOrderedList(),
  },
  {
    id: 'task-list',
    label: 'To-do list',
    description: 'Checklist with checkboxes',
    hint: '[ ]',
    keywords: ['todo', 'task', 'checklist', 'checkbox'],
    icon: ListChecks,
    run: (chain) => chain.toggleTaskList(),
  },
  {
    id: 'blockquote',
    label: 'Quote',
    description: 'Call out a passage',
    hint: '>',
    keywords: ['quote', 'blockquote', 'callout'],
    icon: Quote,
    run: (chain) => chain.toggleBlockquote(),
  },
  {
    id: 'code-block',
    label: 'Code block',
    description: 'Monospaced code',
    hint: '```',
    keywords: ['code', 'snippet', 'pre'],
    icon: SquareCode,
    run: (chain) => chain.toggleCodeBlock(),
  },
  {
    id: 'divider',
    label: 'Divider',
    description: 'Horizontal rule',
    hint: '---',
    keywords: ['divider', 'rule', 'separator', 'hr'],
    icon: Minus,
    run: (chain) => chain.setHorizontalRule(),
  },
  {
    id: 'table',
    label: 'Table',
    description: '3×3 table with a header row',
    keywords: ['table', 'grid', 'columns'],
    icon: Table,
    run: (chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  },
];

/** Case-insensitive label/keyword filter used by the slash menu. */
export function filterSlashItems(query: string): SlashItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...SLASH_ITEMS];
  return SLASH_ITEMS.filter(
    (item) =>
      item.label.toLowerCase().includes(needle) ||
      item.keywords.some((keyword) => keyword.includes(needle)),
  );
}

/** Block-type targets in the selection toolbar. */
export const BLOCK_ITEMS: readonly SlashItem[] = SLASH_ITEMS.filter((item) =>
  [
    'paragraph',
    'heading-1',
    'heading-2',
    'heading-3',
    'bullet-list',
    'ordered-list',
    'task-list',
    'blockquote',
  ].includes(item.id),
);
