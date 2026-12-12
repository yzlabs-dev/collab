import { z } from 'zod';
import { Ulid } from './ids';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

/** Query parameters for cursor-paginated list endpoints. */
export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  cursor: Ulid.optional(),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** A page of results. `nextCursor` is null on the last page. */
export interface Page<T> {
  items: T[];
  nextCursor: Ulid | null;
}

/** Schema for a page of `item`, matching the `Page<T>` interface. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: Ulid.nullable(),
  });
}
