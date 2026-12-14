<!--
  Composer: multi-line chat input with files. Enter sends, Shift+Enter inserts a
  newline. Drafts persist per channel. Files upload with progress and can be
  cancelled; images preview locally before sending. In DMs a document picker
  shares a readable document through the message.
  Keyboard: native textarea, Attach and Send buttons, and a drop/paste
  alternative that is never the only way to attach.
-->
<script lang="ts">
  import type {
    ChannelKind,
    CommandDefinition,
    DocumentDto,
    FileDto,
    MentionToken,
  } from '@collab/shared';
  import {
    buildMentionToken,
    commands as allCommands,
    MESSAGE_MAX_ATTACHMENTS,
    MESSAGE_MAX_CHARS,
    parseMentionTokens,
  } from '@collab/shared';
  import DropdownMenu, { type MenuItem } from '$lib/components/ui/DropdownMenu.svelte';
  import Kbd from '$lib/components/ui/Kbd.svelte';
  import Popover from '$lib/components/ui/Popover.svelte';
  import { chatDrafts } from './drafts.svelte';
  import { unsavedDrafts } from '$lib/features/pwa/drafts.svelte';
  import { validateUploadFiles } from '$lib/features/documents/validation';
  import { AlarmClock, ArrowUp, FileText, FileUp, ListChecks, Plus, Smile } from 'lucide-svelte';
  import { onDestroy, onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import DocumentSharePicker from './attachments/DocumentSharePicker.svelte';
  import PendingAttachmentList from './attachments/PendingAttachmentList.svelte';
  import { attachmentFromDocument, attachmentFromFile } from './attachments/types';
  import type { PendingUpload, SendAttachments } from './attachments/types';
  import { uploadChatFile } from './attachments/upload';
  import { CURATED_EMOJI, emojiLabel } from './format';
  import MentionChipList from './mentions/MentionChipList.svelte';
  import MentionPopover from './mentions/MentionPopover.svelte';
  import { typing } from './typing/store.svelte';
  import CommandPalette from './commands/CommandPalette.svelte';
  import CommandPreview from './commands/CommandPreview.svelte';
  import EphemeralResult from './commands/EphemeralResult.svelte';
  import { runCommand } from './commands/api';
  import {
    browserTimeZone,
    commandsForChannel,
    newCommandClientMsgId,
    parseCommandInput,
    type CommandInput,
  } from './commands/input';
  import { messages } from '$lib/stores/messages.svelte';

  export interface ComposerProps {
    channelId: string;
    channelKind?: ChannelKind;
    memberCount?: number;
    onsend: (body: string, attachments: SendAttachments) => Promise<void> | void;
    disabledReason?: string;
    placeholder?: string;
  }

  let {
    channelId,
    channelKind = 'workspace',
    memberCount = 0,
    onsend,
    disabledReason = '',
    placeholder = 'Write a message',
  }: ComposerProps = $props();

  const generatedId = $props.id();
  const inputId = `${generatedId}-message`;
  const helpId = `${generatedId}-help`;
  const hintId = `${generatedId}-hint`;
  const mentionListId = `${generatedId}-mention-list`;
  const commandListId = `${generatedId}-command-list`;
  const disabled = $derived(Boolean(disabledReason));
  const canShareDocument = $derived(channelKind === 'dm');

  // svelte-ignore state_referenced_locally
  let text = $state(chatDrafts.get(channelId));
  // svelte-ignore state_referenced_locally
  let textChannel = channelId;
  let error = $state('');
  let textarea = $state<HTMLTextAreaElement | null>(null);
  let mentionQuery = $state<string | null>(null);
  let mentionStart = $state(0);
  let mentionActiveId = $state('');
  let popover = $state<{ handleKeydown: (event: KeyboardEvent) => boolean } | null>(null);
  let sending = $state(false);
  let uploads = $state<PendingUpload[]>([]);
  let shared = $state<DocumentDto[]>([]);
  let validationErrors = $state<string[]>([]);
  let announcement = $state('');
  let shareOpen = $state(false);
  let commandIndex = $state(0);
  let ephemeral = $state('');
  let fileInput = $state<HTMLInputElement | null>(null);
  let activeUploadId = $state<string | null>(null);
  let sequence = 0;
  let destroyed = false;
  let commandDismissed = $state(false);
  let emojiOpen = $state(false);
  let hintOpen = $state(false);
  let hintShown = false;
  let pointerCoarse = $state(false);
  let hintTimer: ReturnType<typeof setTimeout> | null = null;

  const controllers = new SvelteMap<string, AbortController>();

  const uploadBusy = $derived(
    uploads.some((item) => item.status === 'queued' || item.status === 'uploading'),
  );
  const activeAttachmentCount = $derived(
    uploads.filter(
      (item) => item.status === 'queued' || item.status === 'uploading' || item.status === 'done',
    ).length + shared.length,
  );
  const remainingSlots = $derived(Math.max(0, MESSAGE_MAX_ATTACHMENTS - activeAttachmentCount));
  const canSend = $derived(
    !disabled && !sending && !uploadBusy && (text.trim().length > 0 || activeAttachmentCount > 0),
  );
  const mentionTokens = $derived(parseMentionTokens(text));
  const mentionOpen = $derived(!disabled && mentionQuery !== null);
  const commandInput = $derived(parseCommandInput(text));
  const commandPaletteOpen = $derived(
    !disabled && commandInput !== null && !commandInput.argsStarted && !commandDismissed,
  );
  const paletteOptions = $derived.by(() => {
    const input = commandInput;
    if (!input || input.argsStarted) return [];
    return commandsForChannel(channelKind).filter((command) => command.name.startsWith(input.name));
  });
  const activeCommand = $derived(
    commandInput ? allCommands.find((command) => command.name === commandInput.name) : undefined,
  );
  const commandAvailable = $derived(
    activeCommand ? activeCommand.availableIn.includes(channelKind) : false,
  );
  const commandActiveId = $derived.by(() => {
    if (!commandPaletteOpen) return '';
    const command = paletteOptions[commandIndex] ?? paletteOptions[0];
    return command ? `${commandListId}-option-${command.name}` : '';
  });

  $effect(() => {
    const id = channelId;
    if (id === textChannel) return;
    textChannel = id;
    text = chatDrafts.get(id);
    error = '';
    mentionQuery = null;
    commandDismissed = false;
  });

  $effect(() => {
    const element = textarea;
    if (!element) return;
    // Autogrow from one line to eight, then scroll inside the textarea.
    element.value = text;
    element.style.height = '0px';
    const max = 8 * 22 + 6;
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 32), max)}px`;
  });

  onMount(() => {
    pointerCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  });

  let previousChannel = '';
  $effect(() => {
    const id = channelId;
    if (id === previousChannel) return;
    if (previousChannel) typing.stop(previousChannel);
    previousChannel = id;
    resetAttachments();
    validationErrors = [];
    ephemeral = '';
    commandIndex = 0;
  });

  $effect(() => {
    const key = `chat:${channelId}`;
    unsavedDrafts.set(key, text.trim().length > 0);
    return () => unsavedDrafts.clear(key);
  });

  onDestroy(() => {
    destroyed = true;
    typing.stop(channelId);
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
    if (hintTimer) clearTimeout(hintTimer);
    releasePreviews(uploads);
  });

  function releasePreviews(items: PendingUpload[]): void {
    for (const item of items) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
  }

  function resetAttachments(): void {
    for (const controller of controllers.values()) controller.abort();
    controllers.clear();
    activeUploadId = null;
    releasePreviews(uploads);
    uploads = [];
    shared = [];
  }

  function onInput(event: Event): void {
    text = (event.currentTarget as HTMLTextAreaElement).value;
    commandIndex = 0;
    commandDismissed = false;
    chatDrafts.set(channelId, text);
    updateMentionContext();
    if (text.trim()) typing.start(channelId);
    else typing.stop(channelId);
  }

  /** Opens the popover when the caret follows `@` at a word boundary. */
  function updateMentionContext(): void {
    const element = textarea;
    if (!element || disabled) {
      mentionQuery = null;
      return;
    }
    const position = element.selectionStart ?? text.length;
    const match = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, position));
    if (!match) {
      mentionQuery = null;
      return;
    }
    const query = match[2] ?? '';
    mentionQuery = query;
    mentionStart = position - query.length - 1;
  }

  function onKeyup(event: KeyboardEvent): void {
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === 'Escape' ||
      event.key === 'Tab'
    ) {
      return;
    }
    updateMentionContext();
  }

  function insertMention(token: MentionToken): void {
    const element = textarea;
    const end = element?.selectionStart ?? text.length;
    const insertion = `${buildMentionToken(token.type, token.id)} `;
    const next = `${text.slice(0, mentionStart)}${insertion}${text.slice(end)}`;
    text = next;
    chatDrafts.set(channelId, next);
    mentionQuery = null;
    queueMicrotask(() => {
      element?.focus();
      const caret = mentionStart + insertion.length;
      element?.setSelectionRange(caret, caret);
    });
  }

  function removeMention(token: MentionToken): void {
    const raw = buildMentionToken(token.type, token.id);
    const next = text
      .split(raw)
      .join('')
      .replace(/[ \t]{2,}/g, ' ');
    text = next;
    chatDrafts.set(channelId, next);
    mentionQuery = null;
  }

  export function addFiles(files: Iterable<File>): void {
    if (disabled) return;
    const list = [...files];
    if (list.length === 0) return;

    const { accepted, rejected } = validateUploadFiles(list);
    const messages = rejected.map((item) => item.message);
    const room = Math.max(
      0,
      MESSAGE_MAX_ATTACHMENTS -
        (uploads.filter((item) => item.status !== 'cancelled' && item.status !== 'error').length +
          shared.length),
    );
    if (accepted.length > room) {
      messages.push(
        room === 0
          ? `At most ${MESSAGE_MAX_ATTACHMENTS} attachments can be attached to one message.`
          : `Only ${room} more ${room === 1 ? 'attachment fits' : 'attachments fit'} on this message.`,
      );
    }
    validationErrors = messages;
    const chosen = accepted.slice(0, room);
    if (chosen.length === 0) return;

    for (const file of chosen) {
      uploads.push({
        id: `upload-${++sequence}`,
        file,
        status: 'queued',
        progress: 0,
        error: '',
        uploaded: null,
        previewUrl:
          file.type.toLowerCase().startsWith('image/') && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(file)
            : '',
      });
    }
    announce(`${chosen.length} ${chosen.length === 1 ? 'file' : 'files'} added.`);
    void pump();
  }

  async function pump(): Promise<void> {
    if (activeUploadId || disabled || destroyed) return;
    const next = uploads.find((item) => item.status === 'queued');
    if (!next) return;

    activeUploadId = next.id;
    next.status = 'uploading';
    next.progress = 0;
    next.error = '';
    const controller = new AbortController();
    controllers.set(next.id, controller);
    try {
      const uploaded: FileDto = await uploadChatFile(next.file, {
        signal: controller.signal,
        onProgress: (percent) => {
          next.progress = percent;
        },
      });
      next.uploaded = uploaded;
      next.status = 'done';
      next.progress = 100;
      announce(`Uploaded ${next.file.name}.`);
    } catch (cause) {
      if (controller.signal.aborted) {
        next.status = 'cancelled';
        announce(`Upload cancelled: ${next.file.name}.`);
      } else {
        next.status = 'error';
        next.error = cause instanceof Error ? cause.message : 'Could not upload this file.';
        announce(`Upload failed: ${next.file.name}. ${next.error}`);
      }
    } finally {
      controllers.delete(next.id);
      activeUploadId = null;
      if (!destroyed) void pump();
    }
  }

  function cancelUpload(id: string): void {
    const item = uploads.find((entry) => entry.id === id);
    if (!item) return;
    if (item.status === 'queued') {
      item.status = 'cancelled';
      announce(`Removed ${item.file.name} from the upload queue.`);
      return;
    }
    controllers.get(id)?.abort();
  }

  function removeUpload(id: string): void {
    const item = uploads.find((entry) => entry.id === id);
    if (!item) return;
    controllers.get(id)?.abort();
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    uploads = uploads.filter((entry) => entry.id !== id);
  }

  function addSharedDocument(document: DocumentDto): void {
    if (shared.some((item) => item.id === document.id)) return;
    if (activeAttachmentCount >= MESSAGE_MAX_ATTACHMENTS) {
      validationErrors = [`At most ${MESSAGE_MAX_ATTACHMENTS} attachments are allowed.`];
      return;
    }
    validationErrors = [];
    shared = [...shared, document];
    announce(`${document.name} added to the message.`);
  }

  function removeSharedDocument(documentId: string): void {
    shared = shared.filter((item) => item.id !== documentId);
  }

  function payload(): SendAttachments {
    const done = uploads.filter(
      (item): item is PendingUpload & { uploaded: FileDto } =>
        item.status === 'done' && item.uploaded !== null,
    );
    return {
      attachmentFileIds: done.map((item) => item.uploaded.id),
      shareDocumentIds: shared.map((document) => document.id),
      attachments: [
        ...done.map((item) => attachmentFromFile(item.uploaded)),
        ...shared.map(attachmentFromDocument),
      ],
    };
  }

  async function submitCommand(input: CommandInput): Promise<void> {
    const definition = allCommands.find((command) => command.name === input.name);
    if (!definition) {
      error = `Unknown command /${input.name}. Type / to pick a command.`;
      announce(error);
      return;
    }
    if (!definition.availableIn.includes(channelKind)) {
      error = `/${definition.name} is not available in this conversation.`;
      announce(error);
      return;
    }
    if (activeAttachmentCount > 0) {
      error = 'Remove attachments before running a command.';
      announce(error);
      return;
    }
    const parsed = definition.parseArgs(input.rawArgs, {
      now: Date.now(),
      timeZone: browserTimeZone(),
    });
    if (!parsed.ok) {
      error = `${parsed.message} Usage: ${definition.usage}`;
      announce(error);
      return;
    }

    sending = true;
    error = '';
    ephemeral = '';
    typing.stop(channelId);
    try {
      const result = await runCommand(
        channelId,
        definition.name,
        input.rawArgs,
        newCommandClientMsgId(),
      );
      if (result.kind === 'message') {
        messages.receive(result.message);
        announce('Command completed.');
      } else if (result.kind === 'ephemeral') {
        ephemeral = result.text;
        announce(`Command result: ${result.text}`);
      } else {
        announce('Command completed.');
      }
      text = '';
      mentionQuery = null;
      chatDrafts.clear(channelId);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not run the command.';
      announce(error);
    } finally {
      sending = false;
    }
  }

  async function submit(): Promise<void> {
    if (disabled || sending || uploadBusy) return;
    if (commandInput) {
      await submitCommand(commandInput);
      return;
    }
    const attachments = payload();
    const body = text.trim();
    if (!body && attachments.attachments.length === 0) return;

    typing.stop(channelId);
    const saved = text;
    sending = true;
    error = '';
    text = '';
    mentionQuery = null;
    chatDrafts.clear(channelId);
    try {
      await onsend(body, attachments);
      resetAttachments();
      validationErrors = [];
    } catch (cause) {
      text = saved;
      chatDrafts.set(channelId, saved);
      error = cause instanceof Error ? cause.message : 'Could not send the message.';
    } finally {
      sending = false;
    }
  }

  function handleCommandKeydown(event: KeyboardEvent): boolean {
    if (event.key === 'Escape') {
      event.preventDefault();
      commandDismissed = true;
      commandIndex = 0;
      textarea?.focus();
      return true;
    }
    if (paletteOptions.length === 0) return false;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      commandIndex = (commandIndex + 1) % paletteOptions.length;
      return true;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      commandIndex = (commandIndex - 1 + paletteOptions.length) % paletteOptions.length;
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      const command = paletteOptions[commandIndex] ?? paletteOptions[0];
      if (!command) return false;
      event.preventDefault();
      selectCommand(command);
      return true;
    }
    return false;
  }

  function selectCommand(command: CommandDefinition<unknown>): void {
    const next = `/${command.name} `;
    text = next;
    chatDrafts.set(channelId, next);
    commandIndex = 0;
    mentionQuery = null;
    error = '';
    announce(`/${command.name} selected. ${command.usage}`);
    queueMicrotask(() => {
      textarea?.focus();
      textarea?.setSelectionRange(next.length, next.length);
    });
  }

  function onKeydown(event: KeyboardEvent): void {
    if (commandPaletteOpen && handleCommandKeydown(event)) return;
    if (mentionOpen && popover?.handleKeydown(event)) return;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    if (pointerCoarse || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    void submit();
  }

  function onPaste(event: ClipboardEvent): void {
    const files = event.clipboardData?.files;
    if (files && files.length > 0) {
      event.preventDefault();
      addFiles(files);
    }
  }

  function insertText(value: string, selectStart?: number, selectEnd?: number): void {
    const element = textarea;
    const start = element?.selectionStart ?? text.length;
    const end = element?.selectionEnd ?? start;
    const next = `${text.slice(0, start)}${value}${text.slice(end)}`;
    text = next;
    commandDismissed = false;
    chatDrafts.set(channelId, next);
    mentionQuery = null;
    queueMicrotask(() => {
      element?.focus();
      const caret = start + value.length;
      element?.setSelectionRange(
        selectStart === undefined ? caret : start + selectStart,
        selectEnd === undefined ? caret : start + selectEnd,
      );
    });
  }

  function insertEmoji(emoji: string): void {
    insertText(emoji);
    emojiOpen = false;
  }

  function insertTemplate(value: string, selection?: [number, number]): void {
    insertText(value, selection?.[0], selection?.[1]);
  }

  function onFirstFocus(): void {
    if (hintShown || localStorage.getItem('chat.composerHint') === '1') return;
    hintShown = true;
    localStorage.setItem('chat.composerHint', '1');
    hintOpen = true;
    hintTimer = setTimeout(() => {
      hintOpen = false;
      hintTimer = null;
    }, 4000);
  }

  function closeHint(): void {
    hintOpen = false;
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
  }

  const menuItems = $derived.by((): MenuItem[] => {
    const items: MenuItem[] = [
      {
        label: 'Upload file',
        icon: FileUp,
        onSelect: () => {
          fileInput?.click();
          queueMicrotask(() => textarea?.focus());
        },
      },
    ];
    if (canShareDocument) {
      items.push({
        label: 'Share document',
        icon: FileText,
        onSelect: () => {
          shareOpen = true;
          queueMicrotask(() => textarea?.focus());
        },
      });
    }
    items.push(
      {
        label: 'Poll',
        icon: ListChecks,
        onSelect: () => insertTemplate('/poll "Question" "Option A" "Option B"', [7, 15]),
      },
      {
        label: 'Reminder',
        icon: AlarmClock,
        onSelect: () => insertTemplate('/remind me in 30m '),
      },
    );
    return items;
  });

  function announce(message: string): void {
    if (destroyed) return;
    announcement = message;
  }
</script>

<div role="group" aria-label="Message composer">
  {#if disabled}
    <p id={helpId} class="mb-2 text-xs text-warning">{disabledReason}</p>
  {/if}
  {#if error}
    <p role="alert" class="mb-1.5 text-sm text-danger">{error}</p>
  {/if}
  {#if validationErrors.length > 0}
    <ul role="alert" class="mb-1.5 list-none space-y-1 p-0 text-sm text-danger">
      {#each validationErrors as message, index (index)}
        <li>{message}</li>
      {/each}
    </ul>
  {/if}
  {#if ephemeral}
    <EphemeralResult text={ephemeral} ondismiss={() => (ephemeral = '')} />
  {/if}
  {#if commandInput?.argsStarted}
    <CommandPreview
      command={activeCommand}
      name={commandInput.name}
      rawArgs={commandInput.rawArgs}
      available={commandAvailable}
    />
  {/if}

  <div
    class="composer-shell relative rounded-xl border border-border bg-surface-raised p-1.5"
    data-control
  >
    <PendingAttachmentList
      {uploads}
      {shared}
      busy={sending}
      oncancel={cancelUpload}
      onremoveupload={removeUpload}
      onremoveshared={removeSharedDocument}
    />

    <form
      class="flex items-end gap-1"
      onsubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        bind:this={fileInput}
        type="file"
        multiple
        class="sr-only"
        aria-label="Choose files to attach"
        {disabled}
        tabindex="-1"
        onchange={(event) => {
          addFiles(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          textarea?.focus();
        }}
      />

      <DropdownMenu
        label="Add"
        triggerLabel="Add attachment or command"
        items={menuItems}
        class="w-60"
        unstyledTrigger
        triggerClass="inline-grid size-8 shrink-0 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text coarse:size-10"
        onOpenChange={(isOpen) => {
          if (!isOpen) queueMicrotask(() => textarea?.focus());
        }}
      >
        {#snippet trigger()}
          <Plus size={18} aria-hidden="true" />
        {/snippet}
        {#snippet footer()}
          <p class="text-xs leading-5 text-text-muted">
            Type <Kbd>@</Kbd> to mention, <Kbd>/</Kbd> for commands.
            <span class="block"><Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> for a new line.</span>
          </p>
        {/snippet}
      </DropdownMenu>

      <div class="relative min-w-0 flex-1">
        {#if commandPaletteOpen && paletteOptions.length > 0}
          <CommandPalette
            options={paletteOptions}
            listId={commandListId}
            activeId={commandActiveId}
            onselect={selectCommand}
            onhover={(index) => (commandIndex = index)}
          />
        {/if}
        <MentionChipList tokens={mentionTokens} onremove={removeMention} />
        <label for={inputId} class="sr-only">Message</label>
        <textarea
          id={inputId}
          rows="1"
          class="block max-h-[11.5rem] min-h-8 w-full resize-none border-0 bg-transparent px-1 py-[3px] text-[15px] leading-[22px] text-text placeholder:text-text-subtle focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          {placeholder}
          maxlength={MESSAGE_MAX_CHARS}
          {disabled}
          enterkeyhint="send"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={mentionOpen || commandPaletteOpen}
          aria-controls={mentionOpen
            ? mentionListId
            : commandPaletteOpen
              ? commandListId
              : undefined}
          aria-activedescendant={mentionOpen && mentionActiveId
            ? mentionActiveId
            : commandPaletteOpen && commandActiveId
              ? commandActiveId
              : undefined}
          aria-describedby={hintOpen ? hintId : disabled ? helpId : undefined}
          bind:this={textarea}
          bind:value={text}
          oninput={(event) => {
            closeHint();
            onInput(event);
          }}
          onkeyup={onKeyup}
          onkeydown={onKeydown}
          onfocus={onFirstFocus}
          onblur={() => {
            closeHint();
            typing.stop(channelId);
          }}
          onclick={updateMentionContext}
          onpaste={onPaste}></textarea>

        {#if hintOpen}
          <div
            id={hintId}
            role="tooltip"
            class="absolute bottom-full left-0 z-30 mb-2 w-64 rounded-md bg-surface-active px-2 py-1.5 text-xs leading-5 text-text shadow-md"
          >
            Type <Kbd>@</Kbd> to mention, <Kbd>/</Kbd> for commands.
            <span class="block"><Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> for a new line.</span>
          </div>
        {/if}

        {#if mentionOpen}
          <MentionPopover
            bind:this={popover}
            {channelId}
            {channelKind}
            {memberCount}
            query={mentionQuery ?? ''}
            listId={mentionListId}
            bind:activeId={mentionActiveId}
            onselect={(token) => insertMention(token)}
            onclose={() => (mentionQuery = null)}
          />
        {/if}
      </div>

      <div class="hidden lg:block">
        <Popover
          bind:open={emojiOpen}
          label="Insert emoji"
          class="w-64 p-2"
          unstyledTrigger
          triggerClass="inline-grid size-8 shrink-0 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text coarse:size-10"
        >
          {#snippet trigger()}
            <span class="sr-only">Insert emoji</span>
            <Smile size={18} aria-hidden="true" />
          {/snippet}
          <div class="grid grid-cols-8 gap-0.5">
            {#each CURATED_EMOJI as item (item.emoji)}
              <button
                type="button"
                class="grid size-7 place-items-center rounded text-base hover:bg-surface-hover"
                aria-label={emojiLabel(item.emoji)}
                onclick={() => insertEmoji(item.emoji)}
              >
                <span aria-hidden="true">{item.emoji}</span>
              </button>
            {/each}
          </div>
        </Popover>
      </div>

      <button
        type="submit"
        aria-label="Send message"
        class="send-button"
        class:send-ready={canSend}
        disabled={!canSend}
      >
        {#if sending}
          <span
            class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
            aria-hidden="true"
          ></span>
        {:else}
          <ArrowUp size={18} aria-hidden="true" />
        {/if}
      </button>
    </form>
  </div>

  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
</div>

{#if canShareDocument}
  <DocumentSharePicker
    bind:open={shareOpen}
    selectedIds={shared.map((document) => document.id)}
    remaining={remainingSlots}
    onselect={addSharedDocument}
  />
{/if}

<style>
  .composer-shell {
    transition: border-color 120ms ease-out;
  }

  .composer-shell:focus-within {
    border-color: var(--accent);
  }

  .send-button {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    flex-shrink: 0;
    border-radius: 9999px;
    color: var(--text-muted);
    transition: background-color 120ms ease-out;
  }

  .send-button:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--text);
  }

  .send-button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .send-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .send-ready {
    background: var(--accent);
    color: var(--accent-text);
  }

  .send-ready:hover:not(:disabled) {
    background: var(--accent-hover);
    color: var(--accent-text);
  }

  @media (pointer: coarse) {
    .send-button {
      width: 2.5rem;
      height: 2.5rem;
    }
  }
</style>
