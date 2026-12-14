import type { NoteDto } from '@collab/shared';

/** Emitted by the note page after a save so the tree can refresh its row. */
export const NOTE_SAVED_EVENT = 'collab:note-saved';

export type NoteSavedDetail = Pick<
  NoteDto,
  'id' | 'title' | 'updatedAt' | 'visibility' | 'folderId' | 'createdBy' | 'projectId' | 'version'
>;

export function dispatchNoteSaved(note: NoteDto): void {
  window.dispatchEvent(
    new CustomEvent<NoteSavedDetail>(NOTE_SAVED_EVENT, {
      detail: {
        id: note.id,
        title: note.title,
        updatedAt: note.updatedAt,
        visibility: note.visibility,
        folderId: note.folderId,
        createdBy: note.createdBy,
        projectId: note.projectId,
        version: note.version,
      },
    }),
  );
}
