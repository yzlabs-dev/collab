import { z } from 'zod';
import {
  CALENDAR_DEFAULT_REMINDER_OFFSETS,
  CALENDAR_MAX_REMINDER_OFFSET_MINUTES,
  CALENDAR_MAX_REMINDERS,
  CALENDAR_RANGE_MAX_DAYS,
  Visibility,
} from '../constants';
import { Ulid } from '../ids';
import { DateOnly, UnixMs, UserSummaryDto } from './common';
import { IANA_TIMEZONE } from './me';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A URL that meeting participants can open; only http(s) is accepted. */
const MeetingUrl = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), 'Meeting URL must use http or https');

const ReminderOffsets = z
  .array(z.number().int().min(0).max(CALENDAR_MAX_REMINDER_OFFSET_MINUTES))
  .max(CALENDAR_MAX_REMINDERS)
  .refine((values) => new Set(values).size === values.length, 'Reminder offsets must be unique');

const AttendeeIds = z
  .array(Ulid)
  .max(50)
  .refine((values) => new Set(values).size === values.length, 'Attendee ids must be unique');

export const CalendarEventStatus = z.enum(['scheduled', 'cancelled']);
export type CalendarEventStatus = z.infer<typeof CalendarEventStatus>;

/** The invoking user's own response to an invitation. */
export const CalendarResponse = z.enum(['pending', 'accepted', 'declined']);
export type CalendarResponse = z.infer<typeof CalendarResponse>;

export const CreateEventInput = z.object({
  projectId: Ulid.optional(),
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().max(20_000).default(''),
  location: z.string().trim().max(500).default(''),
  meetingUrl: MeetingUrl.nullable().optional(),
  startsAt: UnixMs,
  endsAt: UnixMs,
  allDay: z.boolean().default(false),
  timezone: IANA_TIMEZONE.optional(),
  attendeeIds: AttendeeIds.default([]),
  reminderOffsets: ReminderOffsets.default([...CALENDAR_DEFAULT_REMINDER_OFFSETS]),
  visibility: Visibility.default('public'),
});
export type CreateEventInput = z.infer<typeof CreateEventInput>;

export const UpdateEventInput = z
  .object({
    version: z.number().int().positive(),
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().max(20_000).optional(),
    location: z.string().trim().max(500).optional(),
    meetingUrl: MeetingUrl.nullable().optional(),
    startsAt: UnixMs.optional(),
    endsAt: UnixMs.optional(),
    allDay: z.boolean().optional(),
    timezone: IANA_TIMEZONE.optional(),
    attendeeIds: AttendeeIds.optional(),
    reminderOffsets: ReminderOffsets.optional(),
    visibility: Visibility.optional(),
  })
  .refine(
    (value) =>
      Object.entries(value).some(([key, entry]) => key !== 'version' && entry !== undefined),
    { message: 'Provide at least one field besides version' },
  );
export type UpdateEventInput = z.infer<typeof UpdateEventInput>;

export const RespondToEventInput = z.object({ response: CalendarResponse });
export type RespondToEventInput = z.infer<typeof RespondToEventInput>;

export const AttendeeDto = UserSummaryDto.extend({
  response: CalendarResponse,
  respondedAt: UnixMs.nullable(),
});
export type AttendeeDto = z.infer<typeof AttendeeDto>;

export const CalendarEventDto = z.object({
  id: z.string().min(1),
  projectId: z.string().nullable(),
  visibility: Visibility,
  title: z.string(),
  description: z.string(),
  location: z.string(),
  meetingUrl: z.string().nullable(),
  startsAt: UnixMs,
  endsAt: UnixMs,
  allDay: z.boolean(),
  timezone: z.string(),
  status: CalendarEventStatus,
  createdBy: z.string().min(1),
  version: z.number().int().positive(),
  createdAt: UnixMs,
  updatedAt: UnixMs,
  cancelledAt: UnixMs.nullable(),
  attendees: z.array(AttendeeDto),
  reminderOffsets: z.array(z.number().int().nonnegative()),
});
export type CalendarEventDto = z.infer<typeof CalendarEventDto>;

export const CALENDAR_INCLUDE = ['events', 'milestones', 'tasks'] as const;
export type CalendarInclude = (typeof CALENDAR_INCLUDE)[number];
export const CalendarInclude = z.enum(CALENDAR_INCLUDE);

export const CalendarQuery = z
  .object({
    from: UnixMs,
    to: UnixMs,
    projectId: Ulid.optional(),
    include: z.array(CalendarInclude).default([...CALENDAR_INCLUDE]),
  })
  .refine((value) => value.to >= value.from, {
    message: 'to must not be before from',
    path: ['to'],
  })
  .refine((value) => value.to - value.from <= CALENDAR_RANGE_MAX_DAYS * DAY_MS, {
    message: `Calendar range cannot exceed ${CALENDAR_RANGE_MAX_DAYS} days`,
    path: ['to'],
  });
export type CalendarQuery = z.infer<typeof CalendarQuery>;

/** Milestone or task due-date marker rendered outside the event list. */
export const OverlayItemDto = z.object({
  kind: z.enum(['milestone', 'task']),
  id: z.string().min(1),
  title: z.string(),
  date: DateOnly,
  projectId: Ulid.nullable(),
});
export type OverlayItemDto = z.infer<typeof OverlayItemDto>;

export const CalendarRangeDto = z.object({
  events: z.array(CalendarEventDto),
  overlays: z.array(OverlayItemDto),
});
export type CalendarRangeDto = z.infer<typeof CalendarRangeDto>;
