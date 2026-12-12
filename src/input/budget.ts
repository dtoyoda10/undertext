import { Script, createContext } from 'node:vm';

/** Thrown by `runWithin` when the work did not finish before the deadline. */
export class BudgetExceeded extends Error {
  constructor() {
    super('time budget exceeded');
    this.name = 'BudgetExceeded';
  }
}

// A vm timeout is enforced by a watchdog thread that terminates whatever JavaScript the isolate is running,
// so it interrupts synchronous work (a parser in a quadratic loop, a backtracking regular expression) that
// no timer or promise race on this thread could. The context exists only to carry the call.
const MAX_VM_TIMEOUT_MS = 2 ** 31 - 1;
const slot: { work: (() => unknown) | null } = { work: null };
const context = createContext(slot);
const invoke = new Script('work()');

/**
 * Runs synchronous `work` and returns its result, or throws BudgetExceeded once `deadline` (a `Date.now()`
 * value) passes. State the interrupted work was building is abandoned, so `work` must not leave shared state half-written.
 */
export function runWithin<T>(deadline: number, work: () => T): T {
  // The vm option is a 32-bit integer; a caller's far-off deadline must not turn into a range error.
  const remaining = Math.min(Math.ceil(deadline - Date.now()), MAX_VM_TIMEOUT_MS);
  if (!(remaining > 0)) throw new BudgetExceeded();
  const previous = slot.work;
  slot.work = work;
  try {
    return invoke.runInContext(context, { timeout: remaining }) as T;
  } catch (error) {
    // Not `instanceof Error`: the timeout error may be created in another realm than this module's.
    if ((error as { code?: unknown } | null)?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new BudgetExceeded();
    throw error;
  } finally {
    slot.work = previous;
  }
}
