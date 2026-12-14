import type { Editor, Extensions } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { isAllowedLink } from '$lib/markdown/links';
import { Markdown } from 'tiptap-markdown';
import { createSlashExtension, type SlashController } from './slash';

/**
 * Note editor schema (NOTE-02). Tiptap's StarterKit supplies headings, bold,
 * italic, strike, inline code, code blocks, links, lists, quotes and horizontal
 * rules; task lists and tables are explicit extensions. `tiptap-markdown` wraps
 * the schema with a Markdown parser/serializer so the stored body stays
 * Markdown.
 *
 * Known serializer limitations (verified by tests/notes-markdown.test.ts):
 * - Underline has no Markdown syntax; it is not exposed in the toolbar.
 * - Table cells may contain only inline content when round-tripping. Multi-line
 *   cells and merged cells fall back to raw HTML, which note storage rejects by
 *   policy (rendered read-only output sanitizes it away).
 * - Loose lists are normalized to tight lists; whitespace between items is not
 *   preserved. Ordered lists restart at 1 in Markdown.
 * - Raw HTML is disabled for the parser; pasted tags become text.
 */
export function createNoteEditorExtensions(slash?: SlashController): Extensions {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        isAllowedUri: (url) => isAllowedLink(url),
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({
      placeholder: ({ node }) =>
        node.type.name === 'heading' ? 'Heading' : "Type '/' for commands…",
      includeChildren: true,
    }),
    TableKit.configure({
      table: { resizable: false, HTMLAttributes: { class: 'note-table' } },
    }),
    Markdown.configure({
      html: false,
      linkify: false,
      breaks: false,
      tightLists: true,
      bulletListMarker: '-',
      transformPastedText: true,
      transformCopiedText: true,
    }),
    ...(slash ? [createSlashExtension(slash)] : []),
  ];
}

interface MarkdownEditorStorage {
  markdown: {
    getMarkdown(): string;
  };
}

/** The Markdown serializer installed by the Markdown extension. */
export function getEditorMarkdown(editor: Editor): string {
  // tiptap-markdown injects `storage.markdown` at runtime but its published
  // types do not augment Tiptap's Editor storage.
  const storage = editor.storage as unknown as MarkdownEditorStorage;
  return storage.markdown.getMarkdown();
}

/** Replaces editor content from Markdown without emitting an update event. */
export function setEditorMarkdown(editor: Editor, markdown: string): void {
  editor.commands.setContent(markdown, { emitUpdate: false });
}
