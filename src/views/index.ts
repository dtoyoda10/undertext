import type { ParsedDocument, VisibilityMap } from '../internal.js';
import type { Profile, Segment } from '../types.js';

/** Every text run of the document in order, each marked hidden or visible and tagged with the profiles that contain it. */
export function buildSegments(doc: ParsedDocument, visibility: VisibilityMap): Segment[] {
  void doc;
  void visibility;
  throw new Error('not implemented');
}

/** Whitespace-separated word count of the segments selected by `pick`. */
export function countWords(segments: readonly Segment[], pick: (segment: Segment) => boolean): number {
  void segments;
  void pick;
  throw new Error('not implemented');
}

/** Plain text of the human view (`profile` null) or of one agent profile, with block breaks as newlines. */
export function renderText(segments: readonly Segment[], profile: Profile | null): string {
  void segments;
  void profile;
  throw new Error('not implemented');
}
