/**
 * Ordering keys ("fractional indexes") for drag-and-drop lists.
 *
 * A position is a base-62 string read as a fraction in (0, 1). Strings compare
 * lexicographically in the same order as their numeric value, because the
 * alphabet is ordered by ASCII code and generated keys never end in `0`.
 *
 * `positionBetween(a, b)` returns a key strictly between its bounds. `null`
 * means the start (`a`) or the end (`b`). With no bounds it returns the middle
 * of the space. Inserting `limit` times into one shrinking gap grows the key
 * logarithmically in accuracy, so 1,000 inserts remain fine.
 *
 * No dependency is used; the arithmetic is BigInt on a fixed precision that
 * guarantees room for the midpoint.
 */

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = BigInt(ALPHABET.length);
const ZERO = '0';

function digitValue(character: string, position: number): bigint {
  const value = ALPHABET.indexOf(character);
  if (value < 0) {
    throw new RangeError(`Invalid position character "${character}" at index ${position}`);
  }
  return BigInt(value);
}

/** Value of `value` scaled to exactly `length` base-62 digits. */
function scaledValue(value: string, length: number): bigint {
  let result = 0n;
  for (let index = 0; index < value.length; index += 1) {
    result = result * BASE + digitValue(value[index] ?? '', index);
  }
  return result * BASE ** BigInt(length - value.length);
}

function encode(value: bigint, length: number): string {
  let remaining = value;
  const digits: string[] = [];
  for (let index = 0; index < length; index += 1) {
    digits.push(ALPHABET[Number(remaining % BASE)] ?? ZERO);
    remaining /= BASE;
  }
  return digits.reverse().join('').replace(/0+$/, '');
}

/**
 * Returns a position strictly between `a` and `b`.
 *
 * @throws RangeError when `a >= b`, when a bound contains invalid characters,
 * or when the bounds leave no representable position between them (for
 * example `null` and `"0"`).
 */
export function positionBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && !(a < b)) {
    throw new RangeError(`Position bounds are not ordered: ${a} >= ${b}`);
  }

  const length = Math.max(a?.length ?? 0, b?.length ?? 0) + 1;
  const lower = a === null ? 0n : scaledValue(a, length);
  const upper = b === null ? BASE ** BigInt(length) : scaledValue(b, length);

  if (upper - lower < 2n) {
    throw new RangeError('No position exists between the given bounds');
  }

  const position = encode((lower + upper) / 2n, length);
  if (position.length === 0) {
    throw new RangeError('No position exists between the given bounds');
  }
  return position;
}
