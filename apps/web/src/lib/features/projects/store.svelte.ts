import type { ProjectDto } from '@collab/shared';
import { projectsApi } from './api';

/** Shared project list for the rail and the projects page. */
class ProjectsStore {
  items = $state<ProjectDto[]>([]);
  loading = $state(false);
  loaded = $state(false);
  error = $state('');

  async load(force = false): Promise<ProjectDto[]> {
    if (this.loaded && !force) return this.items;
    if (this.loading) return this.items;
    this.loading = true;
    this.error = '';
    try {
      this.items = await projectsApi.list();
      this.loaded = true;
      return this.items;
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not load projects.';
      return this.items;
    } finally {
      this.loading = false;
    }
  }

  upsert(project: ProjectDto): void {
    const index = this.items.findIndex((item) => item.id === project.id);
    if (index === -1) this.items = [...this.items, project];
    else this.items = this.items.map((item) => (item.id === project.id ? project : item));
  }

  remove(id: string): void {
    this.items = this.items.filter((item) => item.id !== id);
  }

  reset(): void {
    this.items = [];
    this.loaded = false;
    this.error = '';
  }
}

export const projects = new ProjectsStore();
