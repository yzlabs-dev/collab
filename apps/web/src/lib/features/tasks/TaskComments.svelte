<!--
  TaskComments: flat comments with mention chips and a member picker.
  Keyboard: textarea, picker and buttons are native; edit/delete are inline.
  Usage: <TaskComments taskId={task.id} members={project.members} />
-->
<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import { tasksApi } from './api';
  import { relativeTime } from './labels';
  import type { CommentDto, ProjectMemberSummary } from '@collab/shared';

  export interface TaskCommentsProps {
    taskId: string;
    members: ProjectMemberSummary[];
    currentUserId: string;
    isAdmin?: boolean;
    readOnly?: boolean;
  }

  interface Segment {
    kind: 'text' | 'mention';
    text: string;
  }

  let {
    taskId,
    members,
    currentUserId,
    isAdmin = false,
    readOnly = false,
  }: TaskCommentsProps = $props();

  let comments = $state<CommentDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let body = $state('');
  let mentionUserId = $state('');
  let busy = $state(false);
  let announcement = $state('');
  let editingId = $state<string | null>(null);
  let editBody = $state('');
  let confirmDeleteId = $state<string | null>(null);
  let composer = $state<HTMLTextAreaElement | null>(null);

  const memberNames = $derived(new Map(members.map((member) => [member.id, member.name])));

  const mentionPattern = /<@(user|task|milestone|document|note):([^>\s]+)>|<@all>/g;

  function segments(text: string): Segment[] {
    const result: Segment[] = [];
    let lastIndex = 0;
    for (const match of text.matchAll(mentionPattern)) {
      const index = match.index ?? 0;
      if (index > lastIndex) result.push({ kind: 'text', text: text.slice(lastIndex, index) });
      if (match[0] === '<@all>') {
        result.push({ kind: 'mention', text: '@all' });
      } else {
        const type = match[1] ?? '';
        const id = match[2] ?? '';
        result.push({
          kind: 'mention',
          text:
            type === 'user'
              ? `@${memberNames.get(id) ?? 'someone'}`
              : `@${type}`,
        });
      }
      lastIndex = index + match[0].length;
    }
    if (lastIndex < text.length) result.push({ kind: 'text', text: text.slice(lastIndex) });
    return result;
  }

  $effect(() => {
    if (taskId) void load();
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      comments = (await tasksApi.comments(taskId)).items;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load comments.';
    } finally {
      loading = false;
    }
  }

  function insertMention(): void {
    if (!mentionUserId) return;
    const token = `<@user:${mentionUserId}> `;
    const start = composer?.selectionStart ?? body.length;
    const end = composer?.selectionEnd ?? body.length;
    body = `${body.slice(0, start)}${token}${body.slice(end)}`;
    mentionUserId = '';
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const text = body.trim();
    if (!text || readOnly) return;
    busy = true;
    error = '';
    try {
      const created = await tasksApi.addComment(taskId, { body: text });
      comments = [...comments, created];
      body = '';
      announcement = 'Comment added.';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not add the comment.';
    } finally {
      busy = false;
    }
  }

  function startEdit(comment: CommentDto): void {
    editingId = comment.id;
    editBody = comment.body;
  }

  async function saveEdit(comment: CommentDto): Promise<void> {
    if (!editBody.trim()) return;
    try {
      const updated = await tasksApi.updateComment(comment.id, { body: editBody.trim() });
      comments = comments.map((item) => (item.id === updated.id ? updated : item));
      editingId = null;
      announcement = 'Comment updated.';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not update the comment.';
    }
  }

  async function remove(comment: CommentDto): Promise<void> {
    try {
      await tasksApi.removeComment(comment.id);
      comments = comments.filter((item) => item.id !== comment.id);
      confirmDeleteId = null;
      announcement = 'Comment deleted.';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not delete the comment.';
    }
  }

  function canEdit(comment: CommentDto): boolean {
    return !readOnly && comment.author.id === currentUserId;
  }

  function canDelete(comment: CommentDto): boolean {
    return !readOnly && (comment.author.id === currentUserId || isAdmin);
  }
</script>

<section aria-labelledby="comments-heading" class="space-y-3">
  <h2 id="comments-heading" class="text-base font-semibold">Comments</h2>
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  {#if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
  {/if}

  {#if loading}
    <p class="text-sm text-text-muted">Loading comments…</p>
  {:else}
    {#if comments.length === 0}
      <p class="text-sm text-text-muted">No comments yet.</p>
    {:else}
      <ol class="list-none space-y-4 p-0">
        {#each comments as comment (comment.id)}
          <li class="rounded-md border border-border p-3">
            <div class="flex items-center gap-2">
              <Avatar name={comment.author.name} src={comment.author.avatarUrl} class="size-7" />
              <span class="text-sm font-medium">{comment.author.name}</span>
              <time class="text-xs text-text-muted" datetime={new Date(comment.createdAt).toISOString()}>
                {relativeTime(comment.createdAt)}
              </time>
              {#if comment.editedAt}
                <span class="text-xs text-text-muted">(edited)</span>
              {/if}
            </div>

            {#if editingId === comment.id}
              <div class="mt-2 space-y-2">
                <label class="sr-only" for={`edit-comment-${comment.id}`}>Edit comment</label>
                <textarea
                  id={`edit-comment-${comment.id}`}
                  bind:value={editBody}
                  rows={3}
                  class="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text"
                ></textarea>
                <div class="flex justify-end gap-2">
                  <Button variant="ghost" onclick={() => (editingId = null)}>Cancel</Button>
                  <Button onclick={() => void saveEdit(comment)}>Save</Button>
                </div>
              </div>
            {:else}
              <p class="mt-2 whitespace-pre-wrap text-sm">
                {#each segments(comment.body) as segment, index (index)}
                  {#if segment.kind === 'mention'}
                    <span
                      class="rounded-sm bg-surface-raised px-1 font-medium text-accent"
                    >{segment.text}</span>
                  {:else}{segment.text}{/if}
                {/each}
              </p>
              {#if canEdit(comment) || canDelete(comment)}
                <div class="mt-2 flex justify-end gap-2">
                  {#if confirmDeleteId === comment.id}
                    <span class="text-xs text-text-muted">Delete?</span>
                    <Button variant="danger" onclick={() => void remove(comment)}>Confirm</Button>
                    <Button variant="ghost" onclick={() => (confirmDeleteId = null)}>Cancel</Button>
                  {:else}
                    {#if canEdit(comment)}
                      <Button variant="ghost" onclick={() => startEdit(comment)}>Edit</Button>
                    {/if}
                    {#if canDelete(comment)}
                      <Button variant="ghost" onclick={() => (confirmDeleteId = comment.id)}>
                        Delete
                      </Button>
                    {/if}
                  {/if}
                </div>
              {/if}
            {/if}
          </li>
        {/each}
      </ol>
    {/if}

    {#if !readOnly}
      <form class="space-y-2 border-t border-border pt-3" onsubmit={(event) => void submit(event)}>
        <label for="new-comment" class="text-sm font-medium">Add a comment</label>
        <textarea
          id="new-comment"
          bind:this={composer}
          bind:value={body}
          rows={3}
          maxlength={4000}
          class="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text"
          placeholder="Write a comment… Type or insert an @mention"
        ></textarea>
        <div class="flex flex-wrap items-end gap-2">
          <label class="flex flex-col gap-1 text-sm">
            <span class="font-medium">Mention</span>
            <select
              bind:value={mentionUserId}
              class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
            >
              <option value="">Choose a person</option>
              {#each members as member (member.id)}
                <option value={member.id}>{member.name}</option>
              {/each}
            </select>
          </label>
          <Button type="button" variant="secondary" onclick={insertMention} disabled={!mentionUserId}>
            Insert mention
          </Button>
          <Button type="submit" loading={busy} class="ml-auto">Post comment</Button>
        </div>
      </form>
    {/if}
  {/if}
</section>
