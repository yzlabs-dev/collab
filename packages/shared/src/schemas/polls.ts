import { z } from 'zod';
import { Ulid } from '../ids';
import { UnixMs, UserSummaryDto } from './common';

/**
 * Visible poll state (`docs/DATA_MODEL.md` §5, `docs/REALTIME_CHAT.md` §7).
 *
 * Votes are not anonymous. `voters` is limited to current channel members and
 * doubles as the per-viewer selection source: a client marks an option chosen
 * when `voters` contains the viewer. `myVotes` is populated on viewer-scoped
 * REST reads and acknowledgements; broadcast frames may leave it empty.
 */
export const PollOptionDto = z.object({
  id: Ulid,
  label: z.string().min(1),
  position: z.number().int().min(0),
  count: z.number().int().min(0),
  voters: z.array(UserSummaryDto),
});
export type PollOptionDto = z.infer<typeof PollOptionDto>;

export const PollDto = z.object({
  id: Ulid,
  messageId: Ulid,
  question: z.string().min(1),
  multiChoice: z.boolean(),
  closesAt: UnixMs.nullable(),
  closedAt: UnixMs.nullable(),
  /** Closed either explicitly or because `closesAt` has passed. */
  closed: z.boolean(),
  createdBy: z.string().min(1),
  options: z.array(PollOptionDto),
  /** Option ids selected by the viewer of this response. */
  myVotes: z.array(Ulid),
});
export type PollDto = z.infer<typeof PollDto>;

/** `POST /polls/:id/votes`; an empty list clears the actor's votes. */
export const VotePollInput = z.object({
  optionIds: z.array(Ulid).max(10),
});
export type VotePollInput = z.infer<typeof VotePollInput>;
