import type { CalendarEventDto, OverlayItemDto } from '@collab/shared';
import AgendaList from '$lib/features/calendar/AgendaList.svelte';
import MonthGrid from '$lib/features/calendar/MonthGrid.svelte';
import WeekTimeGrid from '$lib/features/calendar/WeekTimeGrid.svelte';
import { formatDateKey, monthMatrix } from '$lib/features/calendar/time';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function makeEvent(overrides: Partial<CalendarEventDto> = {}): CalendarEventDto {
  return {
    id: 'event-1',
    projectId: null,
    visibility: 'private',
    title: 'Team sync',
    description: '',
    location: '',
    meetingUrl: null,
    startsAt: Date.UTC(2026, 0, 15, 10, 0),
    endsAt: Date.UTC(2026, 0, 15, 11, 0),
    allDay: false,
    timezone: 'UTC',
    status: 'scheduled',
    createdBy: 'user-1',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    cancelledAt: null,
    attendees: [],
    reminderOffsets: [15],
    ...overrides,
  };
}

const overlay: OverlayItemDto = {
  kind: 'milestone',
  id: 'milestone-1',
  title: 'Beta milestone',
  date: '2026-01-20',
  projectId: null,
};

function propsForMonth(events: CalendarEventDto[], overlays: OverlayItemDto[] = []) {
  return {
    matrix: monthMatrix('2026-01-15'),
    anchorKey: '2026-01-15',
    events,
    overlays,
    viewerTimezone: 'UTC',
    todayKey: '2026-01-15',
    selectedKey: '2026-01-15',
    onactivate: vi.fn(),
    onevent: vi.fn(),
    onshowagenda: vi.fn(),
  };
}

function dayCell(key: string): HTMLElement {
  const label = formatDateKey(key, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  return screen.getByRole('gridcell', { name: (name) => name.startsWith(label) });
}

describe('MonthGrid', () => {
  it('renders events, read-only due dates and cancelled labels', async () => {
    const cancelled = makeEvent({
      id: 'event-2',
      title: 'Retro',
      status: 'cancelled',
    });
    const { container } = render(MonthGrid, {
      props: propsForMonth([makeEvent(), cancelled], [overlay]),
    });

    const event = screen.getByRole('button', { name: /Team sync/ });
    expect(event).toHaveTextContent('Team sync');
    expect(event).not.toHaveTextContent('Cancelled');

    const cancelledButton = screen.getByRole('button', { name: /Retro/ });
    expect(cancelledButton).toHaveTextContent('Cancelled');
    expect(cancelledButton.querySelector('.line-through')).not.toBeNull();

    expect(screen.getByText('Milestone', { exact: true })).toBeVisible();
    expect(screen.getByText('Beta milestone')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Beta milestone/ })).not.toBeInTheDocument();

    await expectNoViolations(container);
  });

  it('moves focus with arrows and opens a day with Enter', async () => {
    const user = userEvent.setup();
    const props = propsForMonth([makeEvent()]);
    render(MonthGrid, { props });

    dayCell('2026-01-15').focus();
    await user.keyboard('{ArrowRight}');
    await waitFor(() => expect(dayCell('2026-01-16')).toHaveFocus());

    await user.keyboard('{Enter}');
    expect(props.onactivate).toHaveBeenCalledWith('2026-01-16');
  });
});

describe('WeekTimeGrid', () => {
  const week = [
    '2026-01-12',
    '2026-01-13',
    '2026-01-14',
    '2026-01-15',
    '2026-01-16',
    '2026-01-17',
    '2026-01-18',
  ];

  it('lays overlapping timed events out in columns', async () => {
    const first = makeEvent();
    const second = makeEvent({
      id: 'event-2',
      title: 'Design review',
      startsAt: Date.UTC(2026, 0, 15, 9, 30),
      endsAt: Date.UTC(2026, 0, 15, 10, 30),
    });
    const { container } = render(WeekTimeGrid, {
      props: {
        days: week,
        events: [first, second],
        overlays: [{ ...overlay, date: '2026-01-15' }],
        viewerTimezone: 'UTC',
        todayKey: '2026-01-15',
        selectedKey: '2026-01-15',
        onactivate: vi.fn(),
        onevent: vi.fn(),
      },
    });

    const firstButton = screen.getByRole('button', { name: /Team sync/ });
    const secondButton = screen.getByRole('button', { name: /Design review/ });
    expect(firstButton.getAttribute('style')).toMatch(/width: calc\(50%/);
    expect(secondButton.getAttribute('style')).toMatch(/width: calc\(50%/);
    expect(screen.getByText('Milestone', { exact: true })).toBeVisible();

    await expectNoViolations(container);
  });

  it('places a DST-boundary event at its local wall time', async () => {
    const dstWeek = [
      '2026-03-23',
      '2026-03-24',
      '2026-03-25',
      '2026-03-26',
      '2026-03-27',
      '2026-03-28',
      '2026-03-29',
    ];
    const event = makeEvent({
      id: 'dst-event',
      title: 'Spring forward',
      startsAt: Date.UTC(2026, 2, 29, 1, 30),
      endsAt: Date.UTC(2026, 2, 29, 2, 30),
      timezone: 'Europe/Berlin',
    });
    render(WeekTimeGrid, {
      props: {
        days: dstWeek,
        events: [event],
        overlays: [],
        viewerTimezone: 'Europe/Berlin',
        todayKey: '2026-03-29',
        selectedKey: '2026-03-29',
        onactivate: vi.fn(),
        onevent: vi.fn(),
      },
    });

    const button = screen.getByRole('button', { name: /Spring forward/ });
    expect(button).toHaveTextContent('03:30');
    expect(button).toHaveTextContent('04:30');
  });
});

describe('AgendaList', () => {
  it('groups events by day and lists due dates as text', async () => {
    const first = makeEvent();
    const second = makeEvent({
      id: 'event-2',
      title: 'Planning',
      startsAt: Date.UTC(2026, 0, 16, 14, 0),
      endsAt: Date.UTC(2026, 0, 16, 15, 0),
    });
    const { container } = render(AgendaList, {
      props: {
        events: [second, first],
        overlays: [overlay],
        viewerTimezone: 'UTC',
        todayKey: '2026-01-15',
        onevent: vi.fn(),
      },
    });

    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings[0]).toHaveTextContent(
      formatDateKey('2026-01-15', { weekday: 'long', month: 'long', day: 'numeric' }),
    );
    expect(headings[1]).toHaveTextContent(
      formatDateKey('2026-01-16', { weekday: 'long', month: 'long', day: 'numeric' }),
    );
    expect(screen.getByText('Milestone due')).toBeVisible();

    await expectNoViolations(container);
  });
});
