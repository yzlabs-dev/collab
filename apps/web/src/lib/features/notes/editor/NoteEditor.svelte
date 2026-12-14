<!--
  NoteEditor: borderless Tiptap writing surface (NOTE-01, NOTE-02). Markdown is
  the stored format. There is no permanent toolbar: blocks come from the `/`
  menu, inline marks and blocks from the selection bubble, and coarse pointers
  get a compact bar above the keyboard. The Markdown source lives behind the
  page header menu (`mode` prop).
  Keyboard: Tiptap shortcuts (Ctrl/Cmd+B, I, E, Shift+7/8, Alt+1…3), Ctrl/Cmd+K
  link, Ctrl/Cmd+/ (or Ctrl/Cmd+Alt+M) Markdown source.
-->
<script lang="ts">
  import '$lib/markdown/markdown.css';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import { normalizeLink } from '$lib/markdown/links';
  import { createNoteEditorExtensions, getEditorMarkdown, setEditorMarkdown } from './extensions';
  import type { NoteEditorProps } from './loader';
  import type { SlashController } from './slash';
  import { BLOCK_ITEMS, type SlashItem } from './slash-items';
  import { Editor, type ChainedCommands } from '@tiptap/core';
  import {
    Bold,
    ChevronDown,
    Code,
    Heading,
    Italic,
    ListIndentDecrease,
    ListIndentIncrease,
    Link2,
    List,
    ListChecks,
    LinkIcon,
    Plus,
    Redo2,
    Strikethrough,
    Type,
    Undo2,
  } from 'lucide-svelte';
  import { onDestroy, onMount } from 'svelte';

  let {
    bodyMd,
    readOnly = false,
    reloadToken = 0,
    mode = 'rich',
    ontogglemode = () => {},
    onchange,
  }: NoteEditorProps = $props();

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

  interface SlashView {
    open: boolean;
    items: SlashItem[];
    query: string;
    rect: DOMRect | null;
    index: number;
    command: ((item: SlashItem) => void) | null;
  }

  interface BubbleView {
    open: boolean;
    top: number;
    left: number;
    linkOpen: boolean;
    linkValue: string;
    linkError: string;
  }

  let element = $state<HTMLDivElement | null>(null);
  let editor: Editor | null = null;
  let appliedReloadToken = 0;
  let lastMode: 'rich' | 'source' | null = null;
  let initialising = true;
  let announcement = $state('');
  let coarse = $state(false);
  let editorFocused = $state(false);
  let keyboardOffset = $state(0);
  let blurTimer: ReturnType<typeof setTimeout> | null = null;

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

  let slash = $state<SlashView>({
    open: false,
    items: [],
    query: '',
    rect: null,
    index: 0,
    command: null,
  });
  let bubble = $state<BubbleView>({
    open: false,
    top: 0,
    left: 0,
    linkOpen: false,
    linkValue: '',
    linkError: '',
  });
  let linkOpen = $state(false);
  let linkValue = $state('');
  let linkError = $state('');

  const slashController: SlashController = {
    open(state) {
      slash = { ...state, index: 0, open: true };
      announce(`${state.items.length} blocks.`);
    },
    update(state) {
      const index = Math.min(slash.index, Math.max(0, state.items.length - 1));
      slash = { ...state, index, open: true };
    },
    close() {
      slash = { ...slash, open: false };
    },
    keydown(event) {
      if (!slash.open) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const count = slash.items.length;
        if (count > 0) slash.index = (slash.index + delta + count) % count;
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = slash.items[slash.index];
        if (!item) return false;
        event.preventDefault();
        selectSlash(item);
        return true;
      }
      return false;
    },
  };

  const slashStyle = $derived.by(() => {
    const rect = slash.rect;
    if (!rect) return 'top: 40vh; left: 50%; transform: translateX(-50%)';
    const height = Math.min(320, 36 + slash.items.length * 40);
    const below = rect.bottom + 8;
    const top = below + height > window.innerHeight ? Math.max(8, rect.top - height - 8) : below;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - 296));
    return `top: ${top}px; left: ${left}px`;
  });

  const blockMenuItems = $derived(
    BLOCK_ITEMS.map((item) => ({
      label: item.label,
      icon: item.icon,
      onSelect: () => selectBlock(item),
    })),
  );

  const showMobileBar = $derived(
    coarse && editorFocused && !readOnly && mode === 'rich' && !slash.open,
  );
  const activeSlashId = $derived(slash.items[slash.index]?.id ?? null);

  onMount(() => {
    const pointer = window.matchMedia?.('(pointer: coarse)');
    if (pointer) {
      coarse = pointer.matches;
      const onChange = (event: MediaQueryListEvent): void => {
        coarse = event.matches;
        refreshBubble();
      };
      pointer.addEventListener('change', onChange);
      cleanupPointer = () => pointer.removeEventListener('change', onChange);
    }

    const viewport = window.visualViewport;
    const updateKeyboard = (): void => {
      if (!viewport) return;
      keyboardOffset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    };
    updateKeyboard();
    viewport?.addEventListener('resize', updateKeyboard);
    viewport?.addEventListener('scroll', updateKeyboard);

    window.addEventListener('pointerdown', onDocumentPointerDown, true);
    if (!element) return;
    editor = new Editor({
      element,
      extensions: createNoteEditorExtensions(slashController),
      content: bodyMd,
      editable: !readOnly,
      editorProps: {
        attributes: {
          class: 'markdown-body markdown-note note-editor-content',
          role: 'textbox',
          'aria-label': 'Note body',
          'aria-multiline': 'true',
        },
        handleKeyDown: (_view, event) => {
          if (event.key === 'Escape' && bubble.open) {
            event.preventDefault();
            bubble = { ...bubble, open: false, linkOpen: false };
            return true;
          }
          const mod = event.metaKey || event.ctrlKey;
          if (!mod) return false;
          if (event.key.toLowerCase() === 'k') {
            event.preventDefault();
            openLinkDialog();
            return true;
          }
          if (event.key === '/' || (event.altKey && event.key.toLowerCase() === 'm')) {
            event.preventDefault();
            ontogglemode();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: current }) => {
        if (initialising) return;
        refreshFormatting();
        refreshBubble();
        if (mode === 'rich') onchange(getEditorMarkdown(current));
      },
      onSelectionUpdate: () => {
        refreshFormatting();
        refreshBubble();
      },
      onTransaction: () => refreshFormatting(),
      onFocus: () => {
        if (blurTimer) clearTimeout(blurTimer);
        editorFocused = true;
      },
      onBlur: () => {
        if (blurTimer) clearTimeout(blurTimer);
        blurTimer = setTimeout(() => (editorFocused = false), 250);
      },
    });

    initialising = false;
    refreshFormatting();
    return () => {
      cleanupPointer?.();
      viewport?.removeEventListener('resize', updateKeyboard);
      viewport?.removeEventListener('scroll', updateKeyboard);
      window.removeEventListener('pointerdown', onDocumentPointerDown, true);
      if (blurTimer) clearTimeout(blurTimer);
    };
  });

  let cleanupPointer: (() => void) | null = null;

  $effect(() => {
    const token = reloadToken;
    if (!editor || token === appliedReloadToken) return;
    appliedReloadToken = token;
    setEditorMarkdown(editor, bodyMd);
    refreshFormatting();
  });

  $effect(() => {
    if (!editor) return;
    const next = mode;
    if (lastMode === null) {
      lastMode = next;
      return;
    }
    if (next === lastMode) return;
    if (next === 'rich') {
      setEditorMarkdown(editor, bodyMd);
      refreshFormatting();
      requestAnimationFrame(() => editor?.commands.focus());
    } else {
      bubble = { ...bubble, open: false };
      slash = { ...slash, open: false };
      announce('Markdown source editor.');
    }
    lastMode = next;
  });

  $effect(() => {
    editor?.setEditable(!readOnly);
  });

  onDestroy(() => {
    editor?.destroy();
    editor = null;
  });

  function announce(text: string): void {
    announcement = text;
  }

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

  function refreshBubble(): void {
    if (!editor || readOnly || coarse || mode !== 'rich') {
      if (bubble.open) bubble = { ...bubble, open: false, linkOpen: false };
      return;
    }
    const { from, to } = editor.state.selection;
    if (from === to) {
      if (bubble.open) bubble = { ...bubble, open: false, linkOpen: false };
      return;
    }
    const domSelection = window.getSelection();
    const range = domSelection && domSelection.rangeCount > 0 ? domSelection.getRangeAt(0) : null;
    const rect = range?.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;
    const width = 330;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width));
    const above = rect.top - 52;
    bubble = {
      ...bubble,
      open: true,
      left,
      top: above < 8 ? rect.bottom + 8 : above,
    };
  }

  function onDocumentPointerDown(event: PointerEvent): void {
    if (!bubble.open) return;
    const target = event.target as Node | null;
    if (!target) return;
    if (bubbleElement?.contains(target)) return;
    if (element?.contains(target)) return;
    bubble = { ...bubble, open: false, linkOpen: false };
  }

  let bubbleElement = $state<HTMLDivElement | null>(null);

  function run(
    label: string,
    action: (chain: ChainedCommands) => ChainedCommands,
    activeKey?: keyof FormatState,
  ): void {
    if (!editor || readOnly) return;
    action(editor.chain().focus()).run();
    refreshFormatting();
    refreshBubble();
    if (activeKey) announce(`${label} ${formatting[activeKey] ? 'on' : 'off'}.`);
    else announce(`${label}.`);
  }

  function selectBlock(item: SlashItem): void {
    if (!editor) return;
    item.run(editor.chain().focus()).run();
    refreshFormatting();
    refreshBubble();
    announce(`${item.label}.`);
  }

  function selectSlash(item: SlashItem): void {
    const command = slash.command;
    slash = { ...slash, open: false };
    command?.(item);
    announce(`${item.label} inserted.`);
  }

  function insertSlash(): void {
    if (!editor || readOnly) return;
    editor.chain().focus().insertContent('/').run();
  }

  function cycleHeading(): void {
    if (!editor) return;
    if (formatting.h1) run('Heading 2', (chain) => chain.setHeading({ level: 2 }), 'h2');
    else if (formatting.h2) run('Heading 3', (chain) => chain.setHeading({ level: 3 }), 'h3');
    else if (formatting.h3) run('Paragraph', (chain) => chain.setParagraph());
    else run('Heading 1', (chain) => chain.setHeading({ level: 1 }), 'h1');
  }

  function indent(direction: 'in' | 'out'): void {
    if (!editor) return;
    const chain = editor.chain().focus();
    const applied =
      direction === 'in'
        ? chain.sinkListItem('listItem').run() || chain.sinkListItem('taskItem').run()
        : chain.liftListItem('listItem').run() || chain.liftListItem('taskItem').run();
    if (applied) announce(direction === 'in' ? 'Indented.' : 'Outdented.');
  }

  function openLinkDialog(): void {
    if (!editor || readOnly) return;
    const { from, to } = editor.state.selection;
    if (from === to) {
      announce('Select text to add a link.');
      return;
    }
    const href = editor.getAttributes('link').href;
    linkValue = typeof href === 'string' ? href : '';
    linkError = '';
    linkOpen = true;
  }

  function openBubbleLink(): void {
    if (!editor || readOnly) return;
    bubble = {
      ...bubble,
      linkOpen: true,
      linkValue: String(editor.getAttributes('link').href ?? ''),
      linkError: '',
    };
  }

  function applyBubbleLink(): void {
    if (!editor || readOnly) return;
    const link = normalizeLink(bubble.linkValue);
    if (!link) {
      bubble = { ...bubble, linkError: 'Use an http(s) or mailto: link.' };
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: link }).run();
    bubble = { ...bubble, linkOpen: false, linkError: '' };
    refreshFormatting();
    announce('Link added.');
  }

  function removeBubbleLink(): void {
    if (!editor || readOnly) return;
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    bubble = { ...bubble, linkOpen: false, linkError: '' };
    refreshFormatting();
    announce('Link removed.');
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

  function onBubbleKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    bubble = { ...bubble, open: false, linkOpen: false };
    editor?.commands.focus();
  }

  function onSourceInput(event: Event): void {
    const value = (event.currentTarget as HTMLTextAreaElement).value;
    if (!readOnly) onchange(value);
  }
</script>

{#snippet blockTrigger()}
  <span class="inline-flex h-7 items-center gap-1 rounded px-1.5 text-text-muted">
    <Type size={14} aria-hidden="true" />
    <ChevronDown size={12} aria-hidden="true" />
  </span>
{/snippet}

<div class="note-editor relative">
  <div
    id="note-editor-content"
    class:hidden={mode === 'source'}
    class="min-h-[55vh] outline-none"
    bind:this={element}
  ></div>

  {#if mode === 'source'}
    <label for="note-markdown-source" class="sr-only">Markdown source</label>
    <textarea
      id="note-markdown-source"
      class="note-source min-h-[55vh] w-full resize-none bg-transparent font-mono text-sm leading-7 text-text outline-none placeholder:text-text-subtle"
      spellcheck="true"
      readonly={readOnly}
      placeholder="Write Markdown…"
      value={bodyMd}
      oninput={onSourceInput}
      onkeydown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === '/') {
          event.preventDefault();
          ontogglemode();
        }
      }}></textarea>
  {/if}
</div>

{#if slash.open}
  <div
    class="fixed z-50 max-h-72 w-72 overflow-y-auto rounded-lg border border-line bg-surface-raised p-1 shadow-md"
    style={slashStyle}
    role="listbox"
    aria-label="Insert block"
    tabindex="-1"
    aria-activedescendant={activeSlashId ? `slash-option-${activeSlashId}` : undefined}
  >
    {#each slash.items as item, index (item.id)}
      {@const Icon = item.icon}
      <button
        type="button"
        id={`slash-option-${item.id}`}
        role="option"
        aria-selected={index === slash.index}
        class="flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-text aria-selected:bg-surface-active"
        onmousedown={(event) => event.preventDefault()}
        onclick={() => selectSlash(item)}
        onpointermove={() => (slash.index = index)}
      >
        <span class="grid size-6 shrink-0 place-items-center rounded bg-surface text-text-muted">
          <Icon size={15} aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1 truncate">{item.label}</span>
        {#if item.hint}
          <span class="shrink-0 font-mono text-xs text-text-subtle">{item.hint}</span>
        {/if}
      </button>
    {:else}
      <p class="px-2 py-3 text-sm text-text-subtle">No blocks match “{slash.query}”.</p>
    {/each}
  </div>
  <p class="sr-only" aria-live="polite">{slash.items.length} blocks available</p>
{/if}

{#if bubble.open}
  <div
    bind:this={bubbleElement}
    class="fixed z-40 flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-0.5 rounded-lg border border-line bg-surface-raised p-1 shadow-md"
    style={`top: ${bubble.top}px; left: ${bubble.left}px`}
    role="toolbar"
    aria-label="Text formatting"
    tabindex="-1"
    onkeydown={onBubbleKeydown}
  >
    <button
      type="button"
      aria-label="Bold"
      aria-pressed={formatting.bold}
      class="grid size-7 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text aria-pressed:bg-surface-active aria-pressed:text-text"
      onmousedown={(event) => event.preventDefault()}
      onclick={() => run('Bold', (chain) => chain.toggleBold(), 'bold')}
    >
      <Bold size={15} aria-hidden="true" />
    </button>
    <button
      type="button"
      aria-label="Italic"
      aria-pressed={formatting.italic}
      class="grid size-7 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text aria-pressed:bg-surface-active aria-pressed:text-text"
      onmousedown={(event) => event.preventDefault()}
      onclick={() => run('Italic', (chain) => chain.toggleItalic(), 'italic')}
    >
      <Italic size={15} aria-hidden="true" />
    </button>
    <button
      type="button"
      aria-label="Strikethrough"
      aria-pressed={formatting.strike}
      class="grid size-7 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text aria-pressed:bg-surface-active aria-pressed:text-text"
      onmousedown={(event) => event.preventDefault()}
      onclick={() => run('Strikethrough', (chain) => chain.toggleStrike(), 'strike')}
    >
      <Strikethrough size={15} aria-hidden="true" />
    </button>
    <button
      type="button"
      aria-label="Inline code"
      aria-pressed={formatting.code}
      class="grid size-7 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text aria-pressed:bg-surface-active aria-pressed:text-text"
      onmousedown={(event) => event.preventDefault()}
      onclick={() => run('Inline code', (chain) => chain.toggleCode(), 'code')}
    >
      <Code size={15} aria-hidden="true" />
    </button>
    <span class="mx-0.5 h-5 w-px bg-line" aria-hidden="true"></span>
    <DropdownMenu
      label="Block type"
      triggerLabel="Change block type"
      items={blockMenuItems}
      unstyledTrigger
      triggerClass="inline-flex h-7 items-center rounded hover:bg-surface-hover"
      trigger={blockTrigger}
    />
    <span class="mx-0.5 h-5 w-px bg-line" aria-hidden="true"></span>
    <button
      type="button"
      aria-label="Link"
      aria-pressed={formatting.link}
      class="grid size-7 place-items-center rounded text-text-muted hover:bg-surface-hover hover:text-text aria-pressed:bg-surface-active aria-pressed:text-text"
      onmousedown={(event) => event.preventDefault()}
      onclick={openBubbleLink}
    >
      <Link2 size={15} aria-hidden="true" />
    </button>

    {#if bubble.linkOpen}
      <form
        class="mt-1 flex w-full items-center gap-1 border-t border-line pt-1"
        onsubmit={(event) => {
          event.preventDefault();
          applyBubbleLink();
        }}
      >
        <input
          class="h-7 min-w-0 flex-1 rounded border border-border bg-surface px-2 text-xs text-text"
          aria-label="Link URL"
          placeholder="https://…"
          value={bubble.linkValue}
          oninput={(event) => {
            bubble = { ...bubble, linkValue: event.currentTarget.value, linkError: '' };
          }}
        />
        {#if formatting.link}
          <button
            type="button"
            class="rounded px-1.5 py-1 text-xs text-danger hover:bg-surface-hover"
            onclick={removeBubbleLink}
          >
            Remove
          </button>
        {/if}
        <Button type="submit" size="sm">Apply</Button>
      </form>
      {#if bubble.linkError}
        <p role="alert" class="w-full px-1 pt-1 text-xs text-danger">{bubble.linkError}</p>
      {/if}
    {/if}
  </div>
{/if}

{#if showMobileBar}
  <div
    class="fixed inset-x-0 z-40 border-t border-line bg-surface lg:hidden"
    style={`bottom: calc(${keyboardOffset}px + env(safe-area-inset-bottom))`}
  >
    <div class="flex h-11 items-center gap-0.5 overflow-x-auto px-1">
      <IconButton
        label="Bold"
        aria-pressed={formatting.bold}
        onclick={() => run('Bold', (chain) => chain.toggleBold(), 'bold')}
      >
        <Bold size={17} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Italic"
        aria-pressed={formatting.italic}
        onclick={() => run('Italic', (chain) => chain.toggleItalic(), 'italic')}
      >
        <Italic size={17} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Heading"
        aria-pressed={formatting.h1 || formatting.h2 || formatting.h3}
        onclick={cycleHeading}
      >
        <Heading size={17} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Bullet list"
        aria-pressed={formatting.bulletList}
        onclick={() => run('Bullet list', (chain) => chain.toggleBulletList(), 'bulletList')}
      >
        <List size={17} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="To-do list"
        aria-pressed={formatting.taskList}
        onclick={() => run('To-do list', (chain) => chain.toggleTaskList(), 'taskList')}
      >
        <ListChecks size={17} aria-hidden="true" />
      </IconButton>
      <IconButton label="Link" aria-pressed={formatting.link} onclick={openLinkDialog}>
        <LinkIcon size={17} aria-hidden="true" />
      </IconButton>
      <IconButton label="Indent" onclick={() => indent('in')}>
        <ListIndentIncrease size={17} aria-hidden="true" />
      </IconButton>
      <IconButton label="Outdent" onclick={() => indent('out')}>
        <ListIndentDecrease size={17} aria-hidden="true" />
      </IconButton>
      <IconButton label="Undo" onclick={() => run('Undo', (chain) => chain.undo())}>
        <Undo2 size={17} aria-hidden="true" />
      </IconButton>
      <IconButton label="Redo" onclick={() => run('Redo', (chain) => chain.redo())}>
        <Redo2 size={17} aria-hidden="true" />
      </IconButton>
      <IconButton label="Insert block" onclick={insertSlash}>
        <Plus size={17} aria-hidden="true" />
      </IconButton>
    </div>
  </div>
{/if}

<p role="status" aria-live="polite" aria-atomic="true" class="sr-only">{announcement}</p>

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
