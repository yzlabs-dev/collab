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
    MAX_UPLOAD_BYTES,
    MESSAGE_MAX_ATTACHMENTS,
    MESSAGE_MAX_CHARS,
    parseMentionTokens,
  } from '@collab/shared';
  import { chatDrafts } from './drafts.svelte';
  import { unsavedDrafts } from '$lib/features/pwa/drafts.svelte';
  import { validateUploadFiles } from '$lib/features/documents/validation';
  import { Paperclip } from 'lucide-svelte';
  import { onDestroy } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import DocumentSharePicker from './attachments/DocumentSharePicker.svelte';
  import PendingAttachmentList from './attachments/PendingAttachmentList.svelte';
  import { attachmentFromDocument, attachmentFromFile } from './attachments/types';
  import type { PendingUpload, SendAttachments } from './attachments/types';
  import { uploadChatFile } from './attachments/upload';
  import { formatBytes } from '$lib/features/documents/format';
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
  const mentionListId = `${generatedId}-mention-list`;
  const commandListId = `${generatedId}-command-list`;
  const disabled = $derived(Boolean(disabledReason));
  const canShareDocument = $derived(channelKind === 'dm');

  let text = $state('');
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
  let dragging = $state(false);
  let activeUploadId = $state<string | null>(null);
  let sequence = 0;
  let destroyed = false;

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
    !disabled && commandInput !== null && !commandInput.argsStarted,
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
    text = chatDrafts.get(id);
    error = '';
    mentionQuery = null;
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

  function addFiles(files: Iterable<File>): void {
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
      text = '';
      chatDrafts.clear(channelId);
      commandIndex = 0;
      mentionQuery = null;
      announce('Command cancelled.');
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
    if (event.ctrlKey || event.metaKey || event.altKey) return;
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

  function onDragOver(event: DragEvent): void {
    if (disabled || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dragging = true;
  }

  function onDragLeave(event: DragEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as Node).contains(next)) return;
    dragging = false;
  }

  function onDrop(event: DragEvent): void {
    event.preventDefault();
    dragging = false;
    if (disabled) return;
    addFiles(event.dataTransfer?.files ?? []);
  }

  function announce(message: string): void {
    if (destroyed) return;
    announcement = message;
  }
</script>

<div
  class={dragging ? 'rounded-md border border-accent bg-surface-raised p-1' : ''}
  role="group"
  aria-label="Message composer"
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={onDrop}
>
  {#if disabled}
    <p id={helpId} class="mb-2 text-sm text-warning">{disabledReason}</p>
  {:else}
    <p id={helpId} class="mb-2 text-xs text-text-muted">
      Enter sends. Shift+Enter adds a new line. Type @ to mention a person or item, or / for
      commands. Paste or drop files to attach them.
    </p>
  {/if}
  {#if error}
    <p role="alert" class="mb-2 text-sm text-danger">{error}</p>
  {/if}
  {#if validationErrors.length > 0}
    <ul role="alert" class="mb-2 list-none space-y-1 p-0 text-sm text-danger">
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

  <PendingAttachmentList
    {uploads}
    {shared}
    busy={sending}
    oncancel={cancelUpload}
    onremoveupload={removeUpload}
    onremoveshared={removeSharedDocument}
  />

  <form
    class="flex items-end gap-2"
    onsubmit={(event) => {
      event.preventDefault();
      void submit();
    }}
  >
    <div class="flex flex-col gap-1">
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
        }}
      />
      <button
        type="button"
        class="grid size-11 place-items-center rounded-md border border-border text-text-muted hover:bg-surface-raised hover:text-text disabled:cursor-not-allowed disabled:opacity-60"
        aria-label="Attach files"
        title={`Attach files (max ${formatBytes(MAX_UPLOAD_BYTES)} each)`}
        {disabled}
        onclick={() => fileInput?.click()}
      >
        <Paperclip size={18} aria-hidden="true" />
      </button>
    </div>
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
        rows="2"
        class="min-h-11 w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
        {placeholder}
        maxlength={MESSAGE_MAX_CHARS}
        {disabled}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={mentionOpen || commandPaletteOpen}
        aria-controls={mentionOpen ? mentionListId : commandPaletteOpen ? commandListId : undefined}
        aria-activedescendant={mentionOpen && mentionActiveId
          ? mentionActiveId
          : commandPaletteOpen && commandActiveId
            ? commandActiveId
            : undefined}
        aria-describedby={helpId}
        bind:this={textarea}
        bind:value={text}
        oninput={onInput}
        onkeyup={onKeyup}
        onkeydown={onKeydown}
        onblur={() => typing.stop(channelId)}
        onclick={updateMentionContext}
        onpaste={onPaste}></textarea>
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
    <div class="flex flex-col gap-1">
      {#if canShareDocument}
        <button
          type="button"
          class="min-h-9 rounded-md border border-border px-2 text-xs text-text-muted hover:bg-surface-raised hover:text-text disabled:opacity-60"
          {disabled}
          onclick={() => (shareOpen = true)}
        >
          Share document
        </button>
      {/if}
      <button
        type="submit"
        class="inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-text hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        disabled={!canSend}
      >
        {sending ? 'Sending…' : uploadBusy ? 'Uploading…' : 'Send'}
      </button>
    </div>
  </form>

  {#if uploadBusy}
    <p class="mt-1 text-xs text-text-muted">Wait for uploads to finish before sending.</p>
  {/if}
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
