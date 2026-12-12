import type { UnicodeHit } from '../internal.js';

/** Runs of invisible or smuggling characters, in order of appearance. */
export function findInvisible(text: string): UnicodeHit[] {
  void text;
  throw new Error('not implemented');
}

/** `text` with every character that findInvisible reports removed. */
export function stripInvisible(text: string): string {
  void text;
  throw new Error('not implemented');
}
