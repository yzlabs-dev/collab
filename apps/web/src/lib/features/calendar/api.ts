import { apiJson, apiVoid } from '$lib/api/json';
import type {
  CalendarEventDto,
  CalendarInclude,
  CalendarRangeDto,
  CalendarResponse,
  CreateEventInput,
  UpdateEventInput,
} from '@collab/shared';

const base = '/api/v1';

export interface CalendarRangeParams {
  from: number;
  to: number;
  projectId?: string | null;
  include?: CalendarInclude[];
}

function rangePath(params: CalendarRangeParams, include: CalendarInclude[]): string {
  const search = new URLSearchParams({
    from: String(params.from),
    to: String(params.to),
    include: include.join(','),
  });
  if (params.projectId) search.set('projectId', params.projectId);
  return `${base}/calendar?${search.toString()}`;
}

export const calendarApi = {
  range(params: CalendarRangeParams): Promise<CalendarRangeDto> {
    const include = params.include ?? ['events', 'milestones', 'tasks'];
    return apiJson<CalendarRangeDto>(rangePath(params, include));
  },
  get(id: string): Promise<CalendarEventDto> {
    return apiJson<CalendarEventDto>(`${base}/calendar/events/${id}`);
  },
  create(input: CreateEventInput): Promise<CalendarEventDto> {
    return apiJson<CalendarEventDto>(`${base}/calendar/events`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  update(id: string, input: UpdateEventInput): Promise<CalendarEventDto> {
    return apiJson<CalendarEventDto>(`${base}/calendar/events/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  cancel(id: string): Promise<CalendarEventDto> {
    return apiJson<CalendarEventDto>(`${base}/calendar/events/${id}/cancel`, { method: 'POST' });
  },
  remove(id: string): Promise<void> {
    return apiVoid(`${base}/calendar/events/${id}`, { method: 'DELETE' });
  },
  respond(id: string, response: CalendarResponse): Promise<CalendarEventDto> {
    return apiJson<CalendarEventDto>(`${base}/calendar/events/${id}/response`, {
      method: 'PUT',
      body: JSON.stringify({ response }),
    });
  },
};
