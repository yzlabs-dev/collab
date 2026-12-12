import type { PollDto } from '@collab/shared';
import PollCard from '$lib/features/chat/polls/PollCard.svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

const viewer = 'user-me';

function poll(overrides: Partial<PollDto> = {}): PollDto {
  return {
    id: 'poll-1',
    messageId: 'message-1',
    question: 'Lunch?',
    multiChoice: false,
    closesAt: null,
    closedAt: null,
    closed: false,
    createdBy: 'user-other',
    options: [
      {
        id: 'option-a',
        label: 'Pizza',
        position: 0,
        count: 1,
        voters: [{ id: 'user-2', name: 'Maria', avatarUrl: null }],
      },
      {
        id: 'option-b',
        label: 'Sushi',
        position: 1,
        count: 1,
        voters: [{ id: viewer, name: 'Me', avatarUrl: null }],
      },
    ],
    myVotes: ['option-b'],
    ...overrides,
  };
}

describe('PollCard', () => {
  it('renders counts and percentages as text with accessible bars', async () => {
    const { container } = render(PollCard, {
      props: {
        poll: poll(),
        viewerId: viewer,
        onvote: vi.fn(),
        onclear: vi.fn(),
        onclose: vi.fn(),
      },
    });
    expect(screen.getByText('Lunch?')).toBeTruthy();
    expect(screen.getByText('2 votes · No closing time')).toBeTruthy();
    expect(screen.getAllByText('1 vote · 50%')).toHaveLength(2);
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
    await expectNoViolations(container);
  });

  it('casts a single-choice vote through the radio group', async () => {
    const onvote = vi.fn();
    render(PollCard, {
      props: {
        poll: poll(),
        viewerId: viewer,
        onvote,
        onclear: vi.fn(),
        onclose: vi.fn(),
      },
    });
    const pizza = screen.getByRole('radio', { name: /Pizza/ });
    await userEvent.click(pizza);
    expect(onvote).toHaveBeenCalledWith(['option-a']);
  });

  it('toggles multiple choices and clears when the last is unchecked', async () => {
    const onvote = vi.fn();
    const onclear = vi.fn();
    const base = poll({
      multiChoice: true,
      myVotes: [],
      options: poll().options.map((option) => ({ ...option, count: 0, voters: [] })),
    });
    const props = {
      poll: base,
      viewerId: viewer,
      onvote,
      onclear,
      onclose: vi.fn(),
    };
    const { rerender } = render(PollCard, { props });
    await userEvent.click(screen.getByRole('checkbox', { name: /Pizza/ }));
    expect(onvote).toHaveBeenLastCalledWith(['option-a']);

    // The parent applies the vote; rerender with the viewer's choice.
    await rerender({
      ...props,
      poll: {
        ...base,
        options: base.options.map((option, index) =>
          index === 0
            ? { ...option, count: 1, voters: [{ id: viewer, name: 'Me', avatarUrl: null }] }
            : option,
        ),
      },
    });
    await userEvent.click(screen.getByRole('checkbox', { name: /Sushi/ }));
    expect(onvote).toHaveBeenLastCalledWith(['option-a', 'option-b']);

    await userEvent.click(screen.getByRole('button', { name: 'Clear my vote' }));
    expect(onclear).toHaveBeenCalled();
  });

  it('lets the creator close an open poll and disables a closed one', async () => {
    const onclose = vi.fn();
    const props = {
      poll: poll({ createdBy: viewer }),
      viewerId: viewer,
      onvote: vi.fn(),
      onclear: vi.fn(),
      onclose,
    };
    const { unmount } = render(PollCard, { props });
    await userEvent.click(screen.getByRole('button', { name: 'Close poll' }));
    expect(onclose).toHaveBeenCalled();
    unmount();

    render(PollCard, {
      props: {
        ...props,
        poll: poll({
          closed: true,
          closedAt: Date.UTC(2026, 0, 2, 14),
          options: poll().options.map((option) => ({ ...option, count: 0, voters: [] })),
        }),
      },
    });
    expect(screen.getByText('Closed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close poll' })).toBeNull();
    expect(screen.getByRole('radio', { name: /Pizza/ })).toHaveProperty('disabled', true);
  });

  it('hides the close action from a non-creator non-admin', () => {
    render(PollCard, {
      props: {
        poll: poll(),
        viewerId: viewer,
        onvote: vi.fn(),
        onclear: vi.fn(),
        onclose: vi.fn(),
      },
    });
    expect(screen.queryByRole('button', { name: 'Close poll' })).toBeNull();
  });
});
