import type { Component } from 'svelte';

export interface NoteEditorProps {
  bodyMd: string;
  readOnly?: boolean;
  /** Incremented by the page when server content must replace local content. */
  reloadToken?: number;
  /** `source` renders the Markdown textarea instead of the rich editor. */
  mode?: 'rich' | 'source';
  /** Header menu and Ctrl/Cmd+/ ask the page to swap modes. */
  ontogglemode?: () => void;
  onchange: (bodyMd: string) => void;
}

export type NoteEditorComponent = Component<NoteEditorProps>;

// Static importing this module would pull Tiptap (and its ProseMirror bundle)
// into the note list route. The editor chunk is only fetched on note detail.
export async function loadNoteEditor(): Promise<NoteEditorComponent> {
  const module = await import('./NoteEditor.svelte');
  return module.default;
}
