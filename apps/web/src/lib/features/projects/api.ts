import { apiJson, apiVoid } from '$lib/api/json';
import type {
  CreateMilestoneInput,
  CreateProjectInput,
  MilestoneDto,
  MoveMilestoneInput,
  ProjectDto,
  ProjectMemberSummary,
  ProjectOverviewDto,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UserSummaryDto,
} from '@collab/shared';

const base = '/api/v1';

export const projectsApi = {
  list(includeArchived = false): Promise<ProjectDto[]> {
    const query = includeArchived ? '?includeArchived=true' : '';
    return apiJson<ProjectDto[]>(`${base}/projects${query}`);
  },
  get(id: string): Promise<ProjectDto> {
    return apiJson<ProjectDto>(`${base}/projects/${id}`);
  },
  create(input: CreateProjectInput): Promise<ProjectDto> {
    return apiJson<ProjectDto>(`${base}/projects`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  update(id: string, input: UpdateProjectInput): Promise<ProjectDto> {
    return apiJson<ProjectDto>(`${base}/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  setArchived(id: string, archived: boolean): Promise<void> {
    return apiVoid(`${base}/projects/${id}/${archived ? 'archive' : 'unarchive'}`, {
      method: 'POST',
    });
  },
  overview(id: string): Promise<ProjectOverviewDto> {
    return apiJson<ProjectOverviewDto>(`${base}/projects/${id}/overview`);
  },
  members(id: string): Promise<ProjectMemberSummary[]> {
    return apiJson<ProjectMemberSummary[]>(`${base}/projects/${id}/members`);
  },
  addMember(id: string, userId: string): Promise<void> {
    return apiVoid(`${base}/projects/${id}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },
  removeMember(id: string, userId: string): Promise<void> {
    return apiVoid(`${base}/projects/${id}/members/${userId}`, { method: 'DELETE' });
  },
  milestones(id: string): Promise<MilestoneDto[]> {
    return apiJson<MilestoneDto[]>(`${base}/projects/${id}/milestones`);
  },
  createMilestone(projectId: string, input: CreateMilestoneInput): Promise<MilestoneDto> {
    return apiJson<MilestoneDto>(`${base}/projects/${projectId}/milestones`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateMilestone(id: string, input: UpdateMilestoneInput): Promise<MilestoneDto> {
    return apiJson<MilestoneDto>(`${base}/milestones/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  moveMilestone(id: string, input: MoveMilestoneInput): Promise<MilestoneDto> {
    return apiJson<MilestoneDto>(`${base}/milestones/${id}/move`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  deleteMilestone(id: string): Promise<void> {
    return apiVoid(`${base}/milestones/${id}`, { method: 'DELETE' });
  },
  users(): Promise<UserSummaryDto[]> {
    return apiJson<UserSummaryDto[]>(`${base}/users`);
  },
};
