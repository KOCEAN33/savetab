const MADE = 'made-';

/**
 * Id of a group the user made in the list, as opposed to one that open tabs were saved into. The id
 * carries it because every device keeps an id as it is, while a build drops a field it does not sync.
 */
export const madeId = (now?: number): string => MADE + uuidv7(now);
export const isMadeId = (id: string): boolean => id.startsWith(MADE);

/** RFC 9562 UUIDv7: 48-bit ms timestamp, then random bits. Sorts by creation time. */
export function uuidv7(now = Date.now()): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) b[i] = Math.floor(now / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
