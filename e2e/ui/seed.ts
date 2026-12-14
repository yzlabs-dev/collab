import { expect, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { CSRF_HEADERS, E2E_ORIGIN } from '../support/api';
import { signInAsBootstrapAdmin } from '../utils/admin-session';
import { executeLocalD1 } from '../utils/d1';
import { signInAsUser, type SeededUser } from '../utils/user-session';

/**
 * Seeds the local app with realistic content for the UI screenshot harness.
 * Everything goes through the real REST API so the screens see production
 * shapes; only the two sessions and the one "yesterday" message timestamp are
 * written straight to the local D1.
 *
 * The seed is re-runnable: items are found by stable names first, and the chat
 * block is skipped when the channel already has history.
 */

interface Project {
  id: string;
  name: string;
}

interface Milestone {
  id: string;
  title: string;
}

interface Task {
  id: string;
  title: string;
}

interface Folder {
  id: string;
  name: string;
  parentId: string | null;
}

interface Note {
  id: string;
  title: string;
}

interface DocumentRow {
  id: string;
  name: string;
}

interface Channel {
  id: string;
  kind: string;
  name: string | null;
  projectId: string | null;
}

interface Message {
  id: string;
  body: string;
  createdAt: number;
}

interface MessagePage {
  items: Message[];
}

export interface UiSeed {
  projectId: string;
  noteId: string;
  taskId: string;
  conversationId: string;
}

const PROJECT_NAME = 'Collab';
const YESTERDAY_MS = 24 * 60 * 60 * 1000;

async function request<T>(
  context: BrowserContext,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  data?: unknown,
): Promise<T> {
  const response = await context.request.fetch(`${E2E_ORIGIN}/api/v1${path}`, {
    method,
    headers: CSRF_HEADERS,
    ...(data === undefined ? {} : { data: data as Record<string, unknown> }),
  });
  const text = await response.text();
  expect(
    response.ok(),
    `${method} ${path} returned ${response.status()}${text ? `: ${text}` : ''}`,
  ).toBe(true);
  return (text ? JSON.parse(text) : undefined) as T;
}

async function upload(
  context: BrowserContext,
  path: string,
  file: { name: string; mimeType: string; buffer: Buffer },
  fields: Record<string, string> = {},
): Promise<APIResponse> {
  const response = await context.request.fetch(`${E2E_ORIGIN}/api/v1${path}`, {
    method: 'POST',
    headers: CSRF_HEADERS,
    multipart: { file, ...fields },
  });
  const text = await response.text();
  expect(
    response.ok(),
    `POST ${path} returned ${response.status()}${text ? `: ${text}` : ''}`,
  ).toBe(true);
  return response;
}

function dateOnlyInDays(days: number): string {
  const value = new Date();
  value.setDate(value.getDate() + days);
  return value.toLocaleDateString('en-CA');
}

/** Archives leftovers from E2E runs so screenshots only show seed content. */
async function archiveTestProjects(context: BrowserContext): Promise<void> {
  const projects = await request<Array<{ id: string; name: string; archivedAt: number | null }>>(
    context,
    'GET',
    '/projects?includeArchived=true',
  );
  for (const project of projects) {
    if (project.name === PROJECT_NAME) continue;
    const leftover =
      project.name === 'Project' || /^(A11y project|E2E|finish collab)/.test(project.name);
    if (!leftover) continue;
    if (!project.archivedAt) {
      await request(context, 'POST', `/projects/${project.id}/archive`);
    }
  }
}

async function ensureProject(
  context: BrowserContext,
  adminId: string,
  memberId: string,
): Promise<Project> {
  await archiveTestProjects(context);
  const projects = await request<Project[]>(context, 'GET', '/projects');
  const existing = projects.find((project) => project.name === PROJECT_NAME);
  if (existing) {
    const members = await request<{ id: string }[]>(
      context,
      'GET',
      `/projects/${existing.id}/members`,
    );
    for (const userId of [adminId, memberId]) {
      if (members.some((user) => user.id === userId)) continue;
      await context.request.post(`${E2E_ORIGIN}/api/v1/projects/${existing.id}/members`, {
        headers: CSRF_HEADERS,
        data: { userId },
      });
    }
    return existing;
  }
  return request<Project>(context, 'POST', '/projects', {
    name: PROJECT_NAME,
    description: 'The platform we are using right now.',
    memberIds: [adminId, memberId],
  });
}

async function ensureMilestones(context: BrowserContext, projectId: string): Promise<Milestone[]> {
  const milestones = await request<Milestone[]>(
    context,
    'GET',
    `/projects/${projectId}/milestones`,
  );
  const wanted: Array<{ title: string; dueDate: string }> = [
    { title: 'Discovery', dueDate: dateOnlyInDays(2) },
    { title: 'Build', dueDate: dateOnlyInDays(9) },
  ];
  for (const milestone of wanted) {
    if (milestones.some((item) => item.title === milestone.title)) continue;
    const created = await request<Milestone>(
      context,
      'POST',
      `/projects/${projectId}/milestones`,
      milestone,
    );
    milestones.push(created);
  }
  return milestones;
}

interface TaskSeed {
  title: string;
  status: 'todo' | 'in_progress' | 'in_review' | 'done';
  priority: 'urgent' | 'high' | 'medium' | 'low';
  assigneeId?: string;
  dueDate?: string;
  milestone?: string;
  visibility?: 'public' | 'private';
}

async function ensureTasks(
  context: BrowserContext,
  projectId: string,
  adminId: string,
  memberId: string,
  milestones: Milestone[],
): Promise<Task[]> {
  const existing = await request<{ items: Task[] }>(
    context,
    'GET',
    `/tasks?projectId=${projectId}&view=board&limit=200`,
  );
  const tasks = existing.items;
  const milestoneId = (title: string | undefined): string | undefined =>
    title ? milestones.find((item) => item.title === title)?.id : undefined;

  const seeds: TaskSeed[] = [
    {
      title: 'Finalize the visual direction',
      status: 'todo',
      priority: 'high',
      assigneeId: adminId,
      dueDate: dateOnlyInDays(1),
      milestone: 'Discovery',
    },
    {
      title: 'Audit the token system for contrast',
      status: 'todo',
      priority: 'medium',
      assigneeId: memberId,
      milestone: 'Discovery',
    },
    {
      title: 'Fix the overflowing board on narrow screens',
      status: 'in_progress',
      priority: 'urgent',
      assigneeId: adminId,
      dueDate: dateOnlyInDays(-2),
    },
    {
      title: 'Private: draft the launch announcement',
      status: 'todo',
      priority: 'low',
      assigneeId: adminId,
      visibility: 'private',
    },
    {
      title: 'Write the chat composer states',
      status: 'in_progress',
      priority: 'medium',
      assigneeId: memberId,
    },
    {
      title: 'Review the note editor toolbar',
      status: 'in_review',
      priority: 'high',
      assigneeId: adminId,
      milestone: 'Build',
    },
    {
      title: 'Design the mobile navigation',
      status: 'in_review',
      priority: 'medium',
      assigneeId: memberId,
    },
    {
      title: 'Document the design tokens',
      status: 'done',
      priority: 'low',
      milestone: 'Discovery',
    },
    { title: 'Set up the screenshot harness', status: 'done', priority: 'medium' },
    {
      title: 'Map the notes folder tree',
      status: 'done',
      priority: 'high',
      milestone: 'Discovery',
    },
    {
      title: 'Ship the redesigned project header',
      status: 'done',
      priority: 'urgent',
      assigneeId: memberId,
    },
    { title: 'Add empty states for the board', status: 'todo', priority: 'low' },
    {
      title: 'Tighten the task detail drawer',
      status: 'in_progress',
      priority: 'high',
      assigneeId: adminId,
      milestone: 'Build',
    },
    {
      title: 'Prepare the usability test script',
      status: 'todo',
      priority: 'medium',
      assigneeId: memberId,
    },
    {
      title:
        'This is a deliberately long task title that should wrap to two lines without pushing the card layout around',
      status: 'todo',
      priority: 'medium',
    },
  ];

  for (const seed of seeds) {
    if (tasks.some((task) => task.title === seed.title)) continue;
    const created = await request<Task>(context, 'POST', '/tasks', {
      projectId,
      ...seed,
      milestoneId: milestoneId(seed.milestone),
      assigneeId: seed.assigneeId,
    });
    tasks.push(created);
  }
  return tasks;
}

async function ensureFolders(
  context: BrowserContext,
  projectId: string,
  kind: 'note' | 'document',
  names: Array<{ name: string; parent?: string }>,
): Promise<Folder[]> {
  const folders = await request<Folder[]>(
    context,
    'GET',
    `/folders?kind=${kind}&projectId=${projectId}`,
  );
  for (const wanted of names) {
    const parentId = wanted.parent
      ? (folders.find((folder) => folder.name === wanted.parent)?.id ?? null)
      : null;
    const existing = folders.find(
      (folder) => folder.name === wanted.name && folder.parentId === parentId,
    );
    if (existing) continue;
    const created = await request<Folder>(context, 'POST', '/folders', {
      kind,
      projectId,
      parentId,
      name: wanted.name,
    });
    folders.push(created);
  }
  return folders;
}

async function ensureNotes(
  context: BrowserContext,
  projectId: string,
  folders: Folder[],
): Promise<Note[]> {
  const existing = await request<{ items: Note[] }>(
    context,
    'GET',
    `/notes?scope=project&projectId=${projectId}`,
  );
  const notes = existing.items;
  const folderId = (name: string | undefined): string | null =>
    name ? (folders.find((folder) => folder.name === name)?.id ?? null) : null;

  const richBody = [
    'Content first. Chrome is quiet.',
    '',
    '## Rules',
    '',
    '- Surfaces, not outlines',
    '- One obvious next action',
    '- Show on demand',
    '',
    '## Checklist',
    '',
    '- [x] Dark theme',
    '- [x] Light theme',
    '- [ ] Reduced motion audit',
    '',
    '## Tokens',
    '',
    '| Token | Dark | Light |',
    '| --- | --- | --- |',
    '| --bg | #0d1015 | #ffffff |',
    '| --surface | #13171d | #f5f6f8 |',
    '',
    '    :root[data-theme="dark"] { --bg: #0d1015; }',
  ].join('\n');

  const seeds: Array<{ title: string; folder?: string; bodyMd: string }> = [
    { title: 'Design principles', folder: 'Design', bodyMd: richBody },
    {
      title: 'Draft notes',
      folder: 'Drafts',
      bodyMd:
        'Rough notes for the editor direction.\n\n- No permanent toolbar\n- Bubble menu on selection\n- Slash commands for blocks',
    },
    {
      title: 'Moodboard',
      folder: 'Drafts',
      bodyMd: 'Calm surfaces, dense rows, generous space around the content.',
    },
    {
      title: 'Standup 12 Dec',
      folder: 'Meetings',
      bodyMd: '## Updates\n\n- Tokens merged\n- Chat layout next\n- Screenshot harness in progress',
    },
    {
      title: 'Weekly sync',
      folder: 'Meetings',
      bodyMd:
        'Decisions:\n\n1. Dark is the default theme.\n2. Both themes are first-class.\n3. No bordered cards.',
    },
    {
      title: 'Competitive scan',
      folder: 'Research',
      bodyMd:
        'What we borrow, and what we do not.\n\n- Chat: compact rows, hover toolbar\n- Notes: persistent tree, breadcrumbs\n- Lists: dense rows, quiet chrome',
    },
    {
      title: 'Type scale',
      folder: 'Research',
      bodyMd: '15px body, 13px meta, 12px labels. Titles are 32px on the editor page.',
    },
    {
      title: 'Welcome to Collab',
      bodyMd:
        'This workspace keeps projects, notes and chat in one place.\n\nStart with the board, then open a note.',
    },
  ];

  for (const seed of seeds) {
    const existingNote = notes.find((note) => note.title === seed.title);
    if (existingNote) {
      const current = await request<{ bodyMd: string; version: number }>(
        context,
        'GET',
        `/notes/${existingNote.id}`,
      );
      if (current.bodyMd !== seed.bodyMd) {
        await request(context, 'PATCH', `/notes/${existingNote.id}`, {
          version: current.version,
          bodyMd: seed.bodyMd,
        });
      }
      continue;
    }
    const created = await request<Note>(context, 'POST', '/notes', {
      projectId,
      folderId: folderId(seed.folder),
      title: seed.title,
      bodyMd: seed.bodyMd,
      visibility: 'public',
    });
    notes.push(created);
  }
  return notes;
}

async function ensureDocuments(
  context: BrowserContext,
  projectId: string,
  folders: Folder[],
): Promise<void> {
  const existing = await request<{ items: DocumentRow[] }>(
    context,
    'GET',
    `/documents?scope=project&projectId=${projectId}`,
  );
  const names = new Set(existing.items.map((document) => document.name));
  const folderId = folders.find((folder) => folder.name === 'Shared docs')?.id;
  if (!folderId) throw new Error('Shared docs folder missing');

  const files = [
    {
      name: 'redesign-brief.md',
      mimeType: 'text/markdown',
      body: '# Redesign brief\n\nCalm, fast and obvious.\n',
    },
    {
      name: 'standup-notes.txt',
      mimeType: 'text/plain',
      body: 'Standup notes\n\n- Tokens ready\n- Chat next\n',
    },
    {
      name: 'mockup.png',
      mimeType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    },
  ] as const;

  for (const file of files) {
    if (names.has(file.name)) continue;
    await upload(
      context,
      '/documents',
      {
        name: file.name,
        mimeType: file.mimeType,
        buffer: typeof file.body === 'string' ? Buffer.from(file.body) : file.body,
      },
      { projectId, folderId, visibility: 'public' },
    );
  }
}

interface ChannelsSeed {
  general: Channel;
  dm: Channel;
}

async function ensureChannels(
  context: BrowserContext,
  projectId: string,
  memberId: string,
): Promise<ChannelsSeed> {
  const channels = await request<Channel[]>(context, 'GET', '/channels?includeArchived=true');
  const general = channels.find(
    (channel) => channel.kind === 'workspace' && channel.name === 'general',
  );
  if (!general) throw new Error('Workspace #general channel missing');

  const projectChannel = channels.find(
    (channel) =>
      channel.kind === 'project' && channel.projectId === projectId && channel.name === 'general',
  );
  if (!projectChannel) throw new Error('Project #general channel missing');

  const dm = await request<Channel>(context, 'POST', '/dms', { userId: memberId });
  return { general: projectChannel, dm };
}

async function history(context: BrowserContext, channelId: string): Promise<Message[]> {
  const page = await request<MessagePage>(
    context,
    'GET',
    `/channels/${channelId}/messages?limit=100`,
  );
  return page.items;
}

async function sendMessage(
  context: BrowserContext,
  channelId: string,
  body: string,
  extra: Record<string, unknown> = {},
): Promise<Message> {
  return request<Message>(context, 'POST', `/channels/${channelId}/messages`, {
    clientMsgId: `ui-${Math.random().toString(36).slice(2)}-${Date.now()}`,
    body,
    ...extra,
  });
}

async function ensureChat(
  admin: BrowserContext,
  member: BrowserContext,
  adminId: string,
  memberId: string,
  channels: ChannelsSeed,
): Promise<void> {
  const existing = await history(admin, channels.general.id);
  if (existing.length >= 30) return;

  const yesterday = await sendMessage(
    admin,
    channels.general.id,
    'Kicked off the redesign. Notes are in the project folder.',
  );
  executeLocalD1(
    `UPDATE messages SET created_at = ${Date.now() - YESTERDAY_MS} WHERE id = '${yesterday.id}'`,
  );

  const minutesAgo = (minutes: number): number => Date.now() - minutes * 60 * 1000;

  const first = await sendMessage(admin, channels.general.id, 'Morning! Ready for standup?');
  const second = await sendMessage(
    member,
    channels.general.id,
    'Yep — pushing the board changes now.',
  );
  await sendMessage(admin, channels.general.id, 'ok');
  await sendMessage(
    admin,
    channels.general.id,
    'I went through the redesign pack last night. The direction is there: full-bleed chat, a persistent notes tree, and a borderless editor.\n\nThe main thing I want us to protect is the quiet chrome. If a screen needs a box to explain itself, the layout is doing the wrong job.\n\nLet us review the board and notes together before we touch the tokens.',
  );
  await sendMessage(admin, channels.general.id, 'Two more things.');
  await sendMessage(
    admin,
    channels.general.id,
    'Composer states: empty, typing, attachment, poll, and the failed-send retry.',
  );
  await sendMessage(
    admin,
    channels.general.id,
    `<@user:${memberId}> can you review the note editor states after lunch?`,
  );

  const uploaded = await upload(admin, '/files', {
    name: 'mockup.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  const uploadedFile = (await uploaded.json()) as { id: string };
  await sendMessage(admin, channels.general.id, 'Here is the updated mockup.', {
    attachmentFileIds: [uploadedFile.id],
  });

  const toEdit = await sendMessage(
    admin,
    channels.general.id,
    'Working on the token pass now — will share contrast numbers in a bit.',
  );
  await request(admin, 'PATCH', `/messages/${toEdit.id}`, {
    body: 'Working on the token pass now — contrast numbers are in the Figma comments.',
  });
  const toDelete = await sendMessage(admin, channels.general.id, 'Ignore this one, wrong channel.');
  await request(admin, 'DELETE', `/messages/${toDelete.id}`);

  await request(admin, 'PUT', `/messages/${second.id}/reactions/${encodeURIComponent('👍')}`);
  await request(member, 'PUT', `/messages/${first.id}/reactions/${encodeURIComponent('❤️')}`);
  await request(admin, 'PUT', `/messages/${first.id}/reactions/${encodeURIComponent('👍')}`);

  await request(admin, 'POST', `/channels/${channels.general.id}/commands/poll`, {
    rawArgs: '"Which review day works?" "Monday" "Wednesday" "Friday"',
    clientMsgId: `ui-poll-${Date.now()}`,
  });
  await request(admin, 'POST', `/channels/${channels.general.id}/commands/task`, {
    rawArgs: `Polish the task drawer <@user:${memberId}> p:high due:tomorrow`,
    clientMsgId: `ui-task-${Date.now()}`,
  });

  const filler: Array<[BrowserContext, string]> = [
    [member, 'Contrast audit is done for dark. Light is next.'],
    [admin, 'Nice. Any failures?'],
    [member, 'Two muted text pairs and the placeholder in the composer.'],
    [admin, 'Those are the ones I expected. Send me the numbers.'],
    [member, '4.1, 4.3, and 3.9.'],
    [admin, 'Bump subtle text one step and keep the placeholder quiet.'],
    [member, 'On it.'],
    [admin, 'I sketched the mobile nav while waiting.'],
    [admin, 'Five items: Home, Chat, Projects, Calendar, Me.'],
    [member, 'Does chat keep the bottom nav in a conversation?'],
    [admin, 'No, immersive screens hide it.'],
    [member, 'Good. The composer needs the space.'],
    [admin, 'Notes editor hides it too.'],
    [member, 'What about the format bar?'],
    [admin, 'Compact bar above the keyboard, only while editing.'],
    [member, 'Desktop keeps the bubble menu?'],
    [admin, 'Yes, on selection. No permanent toolbar.'],
    [member, 'I like that.'],
    [admin, 'Board columns are next.'],
    [member, 'Equal flex, 280 minimum?'],
    [admin, 'Yes, and no borders. Soft column surfaces.'],
    [member, 'The filter section is too loud today.'],
    [admin, 'Single Filter button, active count badge, chips underneath.'],
    [member, 'Search expands inline?'],
    [admin, 'Yep.'],
    [member, 'Task drawer on mobile is full screen?'],
    [admin, 'Right-hand sheet on desktop, full screen on mobile.'],
    [member, 'Todos, comments, chat, activity tabs stay.'],
    [admin, 'Exactly.'],
    [member, 'Calendar month grid stays as is.'],
    [admin, 'With quieter lines and an accent-soft today circle.'],
    [member, 'Documents use the notes tree pattern.'],
    [admin, 'Same component, different kind.'],
    [member, 'Do we ship this week?'],
    [admin, 'If the harness lands today, yes.'],
    [member, 'Then I will keep reviewing.'],
    [admin, 'Thanks. Ping me when light passes.'],
  ];
  let offset = filler.length;
  for (const [author, body] of filler) {
    const message = await sendMessage(author, channels.general.id, body);
    executeLocalD1(
      `UPDATE messages SET created_at = ${minutesAgo(offset * 7)} WHERE id = '${message.id}'`,
    );
    offset -= 1;
  }

  await sendMessage(admin, channels.dm.id, 'Sent you the updated brief.');
  await sendMessage(member, channels.dm.id, 'Got it — reviewing now.');
  await sendMessage(member, channels.dm.id, 'The notes tree section is much clearer.');

  void adminId;
}

interface CalendarEvent {
  id: string;
  title: string;
}

async function ensureCalendar(
  context: BrowserContext,
  projectId: string,
  memberId: string,
): Promise<void> {
  const now = Date.now();
  const from = now - 2 * YESTERDAY_MS;
  const to = now + 7 * YESTERDAY_MS;
  const existing = await request<{ events: CalendarEvent[] }>(
    context,
    'GET',
    `/calendar?from=${from}&to=${to}`,
  );
  const today = new Date();
  const at = (dayOffset: number, hour: number): number => {
    const value = new Date(today);
    value.setDate(value.getDate() + dayOffset);
    value.setHours(hour, 0, 0, 0);
    return value.getTime();
  };

  const events = [
    { title: 'Design review', startsAt: at(0, 14), endsAt: at(0, 15) },
    { title: 'Screenshot walkthrough', startsAt: at(1, 10), endsAt: at(1, 11) },
  ] as const;

  for (const event of events) {
    if (existing.events.some((item) => item.title === event.title)) continue;
    await request(context, 'POST', '/calendar/events', {
      projectId,
      ...event,
      timezone: 'UTC',
      attendeeIds: [memberId],
      reminderOffsets: [10],
      visibility: 'public',
    });
  }
}

export async function seedUiData(browser: Browser): Promise<UiSeed> {
  const adminContext = await browser.newContext();
  const memberContext = await browser.newContext();

  try {
    await signInAsBootstrapAdmin(adminContext);
    const member: SeededUser = await signInAsUser(memberContext, {
      email: 'sara.chen@collab.local',
      name: 'Sara Chen',
      role: 'member',
    });
    const me = await request<{ user: { id: string } }>(adminContext, 'GET', '/me');
    const adminId = me.user.id;
    // `signInAsUser` upserts by email, so on a re-run the returned id may not be
    // the row that already exists. Read the canonical id back from the API.
    const directory = await request<{ id: string; email: string }[]>(
      adminContext,
      'GET',
      '/admin/users',
    );
    const memberId = directory.find((user) => user.email === member.email)?.id;
    if (!memberId) throw new Error('Seeded member is missing from the admin directory');

    const project = await ensureProject(adminContext, adminId, memberId);
    const milestones = await ensureMilestones(adminContext, project.id);
    const tasks = await ensureTasks(adminContext, project.id, adminId, memberId, milestones);
    const noteFolders = await ensureFolders(adminContext, project.id, 'note', [
      { name: 'Design' },
      { name: 'Drafts', parent: 'Design' },
      { name: 'Meetings' },
      { name: 'Research' },
    ]);
    const notes = await ensureNotes(adminContext, project.id, noteFolders);
    const documentFolders = await ensureFolders(adminContext, project.id, 'document', [
      { name: 'Shared docs' },
    ]);
    await ensureDocuments(adminContext, project.id, documentFolders);
    const channels = await ensureChannels(adminContext, project.id, memberId);
    await ensureChat(adminContext, memberContext, adminId, memberId, channels);
    await ensureCalendar(adminContext, project.id, memberId);

    const note = notes.find((item) => item.title === 'Design principles') ?? notes[0];
    const task = tasks.find((item) => item.title === 'Review the note editor toolbar') ?? tasks[0];
    if (!note || !task) throw new Error('Seed data is incomplete');

    return {
      projectId: project.id,
      noteId: note.id,
      taskId: task.id,
      conversationId: channels.general.id,
    } satisfies UiSeed;
  } finally {
    await adminContext.close();
    await memberContext.close();
  }
}
