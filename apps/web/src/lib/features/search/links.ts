import type { SearchHitDto, SearchType } from '@collab/shared';
import { resolve } from '$app/paths';

export const SEARCH_TYPE_LABELS: Record<SearchType, string> = {
  projects: 'Project',
  tasks: 'Task',
  notes: 'Note',
  documents: 'Document',
  messages: 'Message',
};

/** Deep link for one result. Messages follow `REALTIME_CHAT.md` §9. */
export function hitHref(hit: SearchHitDto): string {
  switch (hit.type) {
    case 'projects':
      return resolve('/(app)/projects/[id]', { id: hit.id });
    case 'tasks':
      return hit.projectId
        ? resolve('/(app)/projects/[id]/tasks/[taskId]', {
            id: hit.projectId,
            taskId: hit.id,
          })
        : resolve('/(app)/me/tasks/[taskId]', { taskId: hit.id });
    case 'notes':
      return hit.projectId
        ? resolve('/(app)/projects/[id]/notes/[noteId]', {
            id: hit.projectId,
            noteId: hit.id,
          })
        : resolve('/(app)/me/notes/[noteId]', { noteId: hit.id });
    case 'documents': {
      const path = hit.projectId
        ? resolve('/(app)/projects/[id]/documents', { id: hit.projectId })
        : resolve('/(app)/me/documents');
      return hit.folderId ? `${path}?folder=${encodeURIComponent(hit.folderId)}` : path;
    }
    case 'messages':
      return hit.channelId
        ? `${resolve('/(app)/chat')}/${encodeURIComponent(hit.channelId)}?around=${encodeURIComponent(hit.id)}`
        : resolve('/(app)/chat');
  }
}

/** Secondary line describing where a result lives. */
export function hitContext(hit: SearchHitDto): string {
  if (hit.type === 'projects') return 'Project';
  if (hit.type === 'messages') {
    return hit.channelName ? `#${hit.channelName}` : 'Direct message';
  }
  return hit.projectName ?? 'Personal';
}
