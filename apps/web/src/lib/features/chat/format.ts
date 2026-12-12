import type { ChannelDto } from '@collab/shared';

/** The reaction picker's fixed set; the text field accepts any emoji. */
export const CURATED_EMOJI = [
  { emoji: '👍', label: 'thumbs up' },
  { emoji: '❤️', label: 'heart' },
  { emoji: '😂', label: 'face with tears of joy' },
  { emoji: '🎉', label: 'party popper' },
  { emoji: '🚀', label: 'rocket' },
  { emoji: '👀', label: 'eyes' },
  { emoji: '🙌', label: 'raising hands' },
  { emoji: '🔥', label: 'fire' },
  { emoji: '✅', label: 'check mark' },
  { emoji: '❌', label: 'cross mark' },
  { emoji: '😮', label: 'face with open mouth' },
  { emoji: '😢', label: 'crying face' },
  { emoji: '🤔', label: 'thinking face' },
  { emoji: '👏', label: 'clapping hands' },
  { emoji: '💯', label: 'hundred points' },
  { emoji: '🥳', label: 'partying face' },
  { emoji: '😅', label: 'grinning face with sweat' },
  { emoji: '😍', label: 'smiling face with heart eyes' },
  { emoji: '😎', label: 'smiling face with sunglasses' },
  { emoji: '🤝', label: 'handshake' },
  { emoji: '💪', label: 'flexed biceps' },
  { emoji: '🙏', label: 'folded hands' },
  { emoji: '⚡', label: 'high voltage' },
  { emoji: '💡', label: 'light bulb' },
] as const;

export function emojiLabel(emoji: string): string {
  return CURATED_EMOJI.find((item) => item.emoji === emoji)?.label ?? 'reaction';
}

/** DM names come from the other member; named channels use their name. */
export function channelDisplayName(channel: ChannelDto, viewerId: string): string {
  if (channel.kind === 'dm') {
    const others = channel.members.filter((member) => member.userId !== viewerId);
    if (others.length === 0) return 'Direct message';
    return others.map((member) => member.name).join(', ');
  }
  if (channel.kind === 'side' && !channel.name?.trim()) {
    return channel.parent?.title ?? 'Side chat';
  }
  return channel.name?.trim() || 'Untitled channel';
}

/** Compact secondary label for the channel list. */
export function channelKindLabel(channel: ChannelDto): string {
  switch (channel.kind) {
    case 'dm':
      return 'Direct message';
    case 'workspace':
      return 'Workspace';
    case 'project':
      return 'Project';
    case 'side':
      return 'Side chat';
  }
}

export function formatMessageTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

export function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function dayLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(timestamp) === dayKey(today.getTime())) return 'Today';
  if (dayKey(timestamp) === dayKey(yesterday.getTime())) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function unreadLabel(count: number): string {
  return count > 99 ? '99+' : String(count);
}
