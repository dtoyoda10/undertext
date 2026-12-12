import { expect, test } from 'vitest';
import { BudgetExceeded, runWithin } from '../../src/input/budget.js';

test('returns the result of work that finishes in time, by identity', () => {
  const value = { ok: true };
  expect(runWithin(Date.now() + 5000, () => value)).toBe(value);
});

test('interrupts synchronous work that outlives the deadline', () => {
  const started = Date.now();
  expect(() =>
    runWithin(started + 100, () => {
      for (;;) /* a parser that never returns */;
    }),
  ).toThrow(BudgetExceeded);
  expect(Date.now() - started).toBeLessThan(3000);
});

test('interrupts a backtracking regular expression', () => {
  const started = Date.now();
  expect(() => runWithin(started + 100, () => /^(a+)+$/.test(`${'a'.repeat(40)}!`))).toThrow(BudgetExceeded);
  expect(Date.now() - started).toBeLessThan(3000);
});

test('a deadline already in the past runs nothing', () => {
  let ran = false;
  expect(() => runWithin(Date.now() - 1, () => (ran = true))).toThrow(BudgetExceeded);
  expect(ran).toBe(false);
});

test('errors thrown by the work pass through unchanged, and the next call still works', () => {
  const failure = new RangeError('boom');
  expect(() =>
    runWithin(Date.now() + 5000, () => {
      throw failure;
    }),
  ).toThrow(failure);
  expect(runWithin(Date.now() + 5000, () => 7)).toBe(7);
});

test('a deadline further off than the vm timer can express is still honoured', () => {
  expect(runWithin(Date.now() + 1e13, () => 'done')).toBe('done');
});
