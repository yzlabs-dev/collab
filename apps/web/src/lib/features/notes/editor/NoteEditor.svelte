<!--
  NoteEditor: lazily loaded Tiptap editor (NOTE-01, NOTE-02). Markdown is the
  stored format; the toolbar has labelled, pressed-state buttons, and the
  Markdown toggle edits the raw source. Links are limited to http(s)/mailto and
  the parser never renders raw HTML or images.
  Keyboard: Tiptap shortcuts (Ctrl/Cmd+B, I, E, Shift+7/8, Alt+1…3) plus
  Ctrl/Cmd+K for links and Ctrl/Cmd+Alt+M for the Markdown source.
-->
<script lang="ts">
  import '$lib/markdown/markdown.css';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import { getEditorMarkdown, setEditorMarkdown, createNoteEditorExtensions } from './extensions';
  import { normalizeLink } from '$lib/markdown/links';
  import type { NoteEditorProps } from './loader';
  import { Editor, type ChainedCommands } from '@tiptap/core';
  import {
    Bold,
    Code,
    Heading1,
    Heading2,
    Heading3,
    Italic,
    Link2,
    List,
    ListChecks,
    ListOrdered,
    Minus,
    Quote,
    Redo2,
    SquareCode,
    Strikethrough,
    Table,
    Undo2,
  } from 'lucide-svelte';
  import { onDestroy, onMount } from 'svelte';
  import ToolbarButton from './ToolbarButton.svelte';

  let { bodyMd, readOnly = false, reloadToken = 0, onchange }: NoteEditorProps = $props();

  interface FormatState {
    bold: boolean;
    italic: boolean;
    strike: boolean;
    code: boolean;
    h1: boolean;
    h2: boolean;
    h3: boolean;
    bulletList: boolean;
    orderedList: boolean;
    taskList: boolean;
    blockquote: boolean;
    codeBlock: boolean;
    link: boolean;
  }

  let element = $state<HTMLDivElement | null>(null);
  let editor: Editor | null = null;
  let mode = $state<'rich' | 'source'>('rich');
  let source = $state('');
  let appliedReloadToken = 0;
  let initialising = true;
  let announcement = $state('');
  let formatting = $state<FormatState>({
    bold: false,
    italic: false,
    strike: false,
    code: false,
    h1: false,
    h2: false,
    h3: false,
    bulletList: false,
    orderedList: false,
    taskList: false,
    blockquote: false,
    codeBlock: false,
    link: false,
  });

  let linkOpen = $state(false);
  let linkValue = $state('');
  let linkError = $state('');

  onMount(() => {
    if (!element) return;
    editor = new Editor({
      element,
      extensions: createNoteEditorExtensions(),
      content: bodyMd,
      editable: !readOnly,
      editorProps: {
        attributes: {
          class: 'markdown-body note-editor-content',
          role: 'textbox',
          'aria-label': 'Note body',
          'aria-multiline': 'true',
        },
        handleKeyDown: (_view, event) => {
          const mod = event.metaKey || event.ctrlKey;
          if (!mod) return false;
          if (event.key.toLowerCase() === 'k') {
            event.preventDefault();
            openLinkDialog();
            return true;
          }
          if (event.altKey && event.key.toLowerCase() === 'm') {
            event.preventDefault();
            toggleMode();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: current }) => {
        if (initialising) return;
        refreshFormatting();
        if (mode === 'rich') onchange(getEditorMarkdown(current));
      },
      onSelectionUpdate: () => refreshFormatting(),
      onTransaction: () => refreshFormatting(),
    });

    initialising = false;
    source = getEditorMarkdown(editor);
    refreshFormatting();
  });

  $effect(() => {
    const token = reloadToken;
    if (!editor || token === appliedReloadToken) return;
    appliedReloadToken = token;
    setEditorMarkdown(editor, bodyMd);
    source = bodyMd;
    refreshFormatting();
  });

  $effect(() => {
    editor?.setEditable(!readOnly);
  });

  onDestroy(() => {
    editor?.destroy();
    editor = null;
  });

  function refreshFormatting(): void {
    if (!editor) return;
    const current = editor;
    formatting = {
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      h1: current.isActive('heading', { level: 1 }),
      h2: current.isActive('heading', { level: 2 }),
      h3: current.isActive('heading', { level: 3 }),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      taskList: current.isActive('taskList'),
      blockquote: current.isActive('blockquote'),
      codeBlock: current.isActive('codeBlock'),
      link: current.isActive('link'),
    };
  }

  function announce(text: string): void {
    announcement = text;
  }

  function run(
    label: string,
    action: (chain: ChainedCommands) => ChainedCommands,
    activeKey?: keyof FormatState,
  ): void {
    if (!editor || readOnly) return;
    action(editor.chain().focus()).run();
    refreshFormatting();
    if (activeKey) announce(`${label} ${formatting[activeKey] ? 'on' : 'off'}.`);
    else announce(`${label}.`);
  }

  function toggleMode(): void {
    if (!editor) return;
    if (mode === 'rich') {
      source = getEditorMarkdown(editor);
      mode = 'source';
      announce('Markdown source editor.');
    } else {
      setEditorMarkdown(editor, source);
      mode = 'rich';
      refreshFormatting();
      announce('Rich text editor.');
    }
  }

  function onSourceInput(event: Event): void {
    const value = (event.currentTarget as HTMLTextAreaElement).value;
    source = value;
    if (!readOnly) onchange(value);
  }

  function openLinkDialog(): void {
    if (!editor || readOnly) return;
    const href = editor.getAttributes('link').href;
    linkValue = typeof href === 'string' ? href : '';
    linkError = '';
    linkOpen = true;
  }

  function applyLink(): void {
    if (!editor || readOnly) return;
    const link = normalizeLink(linkValue);
    if (!link) {
      linkError = 'Use an http(s) or mailto: link.';
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: link }).run();
    linkOpen = false;
    refreshFormatting();
    announce('Link added.');
  }

  function removeLink(): void {
    if (!editor || readOnly) return;
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    linkOpen = false;
    refreshFormatting();
    announce('Link removed.');
  }
</script>

<div class="space-y-2">
  <div
    class="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1"
    role="toolbar"
    aria-label="Note formatting"
    aria-controls="note-editor-content"
  >
    <ToolbarButton
      label="Bold"
      tooltip="Bold (Ctrl/Cmd+B)"
      aria-keyshortcuts="Control+B Meta+B"
      pressed={formatting.bold}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Bold', (chain) => chain.toggleBold(), 'bold')}
    >
      <Bold size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Italic"
      tooltip="Italic (Ctrl/Cmd+I)"
      aria-keyshortcuts="Control+I Meta+I"
      pressed={formatting.italic}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Italic', (chain) => chain.toggleItalic(), 'italic')}
    >
      <Italic size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Strikethrough"
      tooltip="Strikethrough (Ctrl/Cmd+Shift+S)"
      aria-keyshortcuts="Control+Shift+S Meta+Shift+S"
      pressed={formatting.strike}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Strikethrough', (chain) => chain.toggleStrike(), 'strike')}
    >
      <Strikethrough size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Inline code"
      tooltip="Inline code (Ctrl/Cmd+E)"
      aria-keyshortcuts="Control+E Meta+E"
      pressed={formatting.code}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Inline code', (chain) => chain.toggleCode(), 'code')}
    >
      <Code size={16} aria-hidden="true" />
    </ToolbarButton>

    <span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

    <ToolbarButton
      label="Heading 1"
      tooltip="Heading 1 (Ctrl/Cmd+Alt+1)"
      aria-keyshortcuts="Control+Alt+1 Meta+Alt+1"
      pressed={formatting.h1}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Heading 1', (chain) => chain.toggleHeading({ level: 1 }), 'h1')}
    >
      <Heading1 size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Heading 2"
      tooltip="Heading 2 (Ctrl/Cmd+Alt+2)"
      aria-keyshortcuts="Control+Alt+2 Meta+Alt+2"
      pressed={formatting.h2}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Heading 2', (chain) => chain.toggleHeading({ level: 2 }), 'h2')}
    >
      <Heading2 size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Heading 3"
      tooltip="Heading 3 (Ctrl/Cmd+Alt+3)"
      aria-keyshortcuts="Control+Alt+3 Meta+Alt+3"
      pressed={formatting.h3}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Heading 3', (chain) => chain.toggleHeading({ level: 3 }), 'h3')}
    >
      <Heading3 size={16} aria-hidden="true" />
    </ToolbarButton>

    <span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

    <ToolbarButton
      label="Bullet list"
      tooltip="Bullet list (Ctrl/Cmd+Shift+8)"
      pressed={formatting.bulletList}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Bullet list', (chain) => chain.toggleBulletList(), 'bulletList')}
    >
      <List size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Numbered list"
      tooltip="Numbered list (Ctrl/Cmd+Shift+7)"
      pressed={formatting.orderedList}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Numbered list', (chain) => chain.toggleOrderedList(), 'orderedList')}
    >
      <ListOrdered size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Checklist"
      tooltip="Checklist"
      pressed={formatting.taskList}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Checklist', (chain) => chain.toggleTaskList(), 'taskList')}
    >
      <ListChecks size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Quote"
      tooltip="Quote (Ctrl/Cmd+Shift+B)"
      pressed={formatting.blockquote}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Quote', (chain) => chain.toggleBlockquote(), 'blockquote')}
    >
      <Quote size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Code block"
      tooltip="Code block (Ctrl/Cmd+Alt+C)"
      pressed={formatting.codeBlock}
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Code block', (chain) => chain.toggleCodeBlock(), 'codeBlock')}
    >
      <SquareCode size={16} aria-hidden="true" />
    </ToolbarButton>

    <span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

    <ToolbarButton
      label="Link"
      tooltip="Link (Ctrl/Cmd+K)"
      aria-keyshortcuts="Control+K Meta+K"
      pressed={formatting.link}
      disabled={readOnly || mode === 'source'}
      onclick={openLinkDialog}
    >
      <Link2 size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Insert table"
      tooltip="Insert a 3×3 table"
      disabled={readOnly || mode === 'source'}
      onclick={() =>
        run('Table inserted', (chain) =>
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
        )}
    >
      <Table size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Horizontal rule"
      tooltip="Horizontal rule"
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Horizontal rule inserted', (chain) => chain.setHorizontalRule())}
    >
      <Minus size={16} aria-hidden="true" />
    </ToolbarButton>

    <span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>

    <ToolbarButton
      label="Undo"
      tooltip="Undo (Ctrl/Cmd+Z)"
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Undo', (chain) => chain.undo())}
    >
      <Undo2 size={16} aria-hidden="true" />
    </ToolbarButton>
    <ToolbarButton
      label="Redo"
      tooltip="Redo (Ctrl/Cmd+Shift+Z)"
      disabled={readOnly || mode === 'source'}
      onclick={() => run('Redo', (chain) => chain.redo())}
    >
      <Redo2 size={16} aria-hidden="true" />
    </ToolbarButton>

    <div class="ml-auto">
      <Button variant="secondary" aria-pressed={mode === 'source'} onclick={toggleMode}>
        {mode === 'rich' ? 'Markdown' : 'Rich text'}
      </Button>
    </div>
  </div>

  <div
    id="note-editor-content"
    class:min-h-64={mode === 'rich'}
    class:hidden={mode === 'source'}
    class="rounded-lg border border-border bg-surface px-4 py-3 focus-within:border-accent"
    bind:this={element}
  ></div>
  {#if mode === 'source'}
    <label for="note-markdown-source" class="block text-sm font-medium">Markdown source</label>
    <textarea
      id="note-markdown-source"
      class="min-h-64 w-full rounded-lg border border-border bg-surface px-4 py-3 font-mono text-sm text-text"
      spellcheck="true"
      readonly={readOnly}
      value={source}
      oninput={onSourceInput}></textarea>
  {/if}

  <p class="text-xs text-text-muted">
    Shortcuts: Ctrl/Cmd+B bold, I italic, K link, Ctrl/Cmd+Alt+M Markdown source. Markdown is stored
    as the source of truth.
  </p>

  <p role="status" aria-live="polite" aria-atomic="true" class="sr-only">{announcement}</p>
</div>

<Dialog
  bind:open={linkOpen}
  title="Link"
  description="Only http(s) and mailto: links are allowed. No raw HTML."
>
  <form
    class="space-y-4"
    onsubmit={(event) => {
      event.preventDefault();
      applyLink();
    }}
  >
    <Input label="Link URL" bind:value={linkValue} error={linkError} />
    <div class="flex flex-wrap justify-end gap-2">
      {#if formatting.link}
        <Button variant="danger" onclick={removeLink}>Remove link</Button>
      {/if}
      <Button variant="secondary" onclick={() => (linkOpen = false)}>Cancel</Button>
      <Button type="submit">Apply link</Button>
    </div>
  </form>
</Dialog>
