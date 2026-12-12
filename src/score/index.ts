import type { ScoreResult } from '../internal.js';
import type { TechniqueId } from '../types.js';

/** Deterministic instruction-likeness of one hidden text. `techniques` lets Unicode smuggling raise the floor. */
export function scoreText(text: string, techniques: readonly TechniqueId[]): ScoreResult {
  void text;
  void techniques;
  throw new Error('not implemented');
}
