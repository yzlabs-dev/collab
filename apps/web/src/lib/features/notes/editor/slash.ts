import { Extension } from '@tiptap/core';
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion';
import { filterSlashItems, type SlashItem } from './slash-items';

export interface SlashState {
  items: SlashItem[];
  query: string;
  rect: DOMRect | null;
  index: number;
  command: (item: SlashItem) => void;
}

export interface SlashController {
  open(state: Omit<SlashState, 'index'>): void;
  update(state: Omit<SlashState, 'index'>): void;
  close(): void;
  /** Returns true when the key was consumed by the menu. */
  keydown(event: KeyboardEvent): boolean;
}

function toState(props: SuggestionProps<SlashItem, SlashItem>) {
  return {
    items: props.items,
    query: props.query,
    rect: props.clientRect?.() ?? null,
    command: (item: SlashItem) => props.command(item),
  };
}

/**
 * `/` block menu for the note editor. The Suggestion plugin owns matching and
 * Escape dismissal; the Svelte component owns rendering and arrow-key state.
 */
export function createSlashExtension(controller: SlashController): Extension {
  return Extension.create({
    name: 'slashMenu',
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          char: '/',
          startOfLine: false,
          items: ({ query }) => filterSlashItems(query),
          command: ({ editor, range, props }) => {
            props.run(editor.chain().focus().deleteRange(range)).run();
          },
          render: () => ({
            onStart: (props) => controller.open(toState(props)),
            onUpdate: (props) => controller.update(toState(props)),
            onExit: () => controller.close(),
            onKeyDown: ({ event }) => controller.keydown(event),
          }),
        }),
      ];
    },
  });
}
