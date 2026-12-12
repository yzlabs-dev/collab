import type { ProjectDto } from '@collab/shared';

export interface ProjectContextValue {
  readonly project: ProjectDto | null;
  refresh(): Promise<void>;
}

export const PROJECT_CONTEXT = Symbol('project-context');
