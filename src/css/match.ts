import { compile } from 'css-select';
import { isTag } from 'domhandler';
import type { AnyNode, Element } from 'domhandler';
import type { SelectorPart } from './rules.js';

export type ElementTest = (element: Element) => boolean;

/** Compiled compound selectors, shared by every rule of one document. Null marks a compound css-select rejects. */
export type CompoundCache = Map<string, ElementTest | null>;

interface Stage {
  test: ElementTest;
  combinator: SelectorPart['combinator'];
  /** Whether an element matches the selector up to and including this compound. */
  decided: Map<Element, boolean>;
  /** Whether an ancestor (or earlier sibling, for `~`) of an element matches up to this compound. */
  reachable: Map<Element, boolean>;
}

function compileCompound(compound: string, cache: CompoundCache): ElementTest | null {
  let test = cache.get(compound);
  if (test === undefined) {
    try {
      test = compile<AnyNode, Element>(compound);
    } catch {
      test = null;
    }
    cache.set(compound, test);
  }
  return test;
}

function parentOf(element: Element): Element | null {
  const parent = element.parent;
  return parent !== null && isTag(parent) ? parent : null;
}

function previousOf(element: Element): Element | null {
  let node = element.prev;
  while (node !== null && !isTag(node)) node = node.prev;
  return node;
}

/**
 * A predicate for a selector split at its combinators, or null when css-select cannot compile one of the compounds.
 *
 * css-select matches combinators by backtracking, which is exponential in the number of descendant combinators
 * (`x div div div div b` over nested divs). Here each (compound, element) pair is decided once and remembered,
 * so the work is linear in the elements visited however long the chain is.
 */
export function chainMatcher(parts: readonly SelectorPart[], cache: CompoundCache): ElementTest | null {
  const stages: Stage[] = [];
  for (const part of parts) {
    const test = compileCompound(part.compound, cache);
    if (test === null) return null;
    stages.push({ test, combinator: part.combinator, decided: new Map(), reachable: new Map() });
  }
  const only = stages[0];
  if (only === undefined) return null;
  if (stages.length === 1) return only.test;

  const someReachable = (index: number, element: Element, step: (from: Element) => Element | null): boolean => {
    const memo = stages[index]?.reachable;
    if (memo === undefined) return false;
    const walked: Element[] = [];
    let result = false;
    let current = element;
    for (;;) {
      const known = memo.get(current);
      if (known !== undefined) {
        result = known;
        break;
      }
      walked.push(current);
      const next = step(current);
      if (next === null) break;
      if (matchesUpTo(index, next)) {
        result = true;
        break;
      }
      current = next;
    }
    for (const visited of walked) memo.set(visited, result);
    return result;
  };

  // Recursion depth is bounded by the number of compounds, never by the depth of the document.
  const matchesUpTo = (index: number, element: Element): boolean => {
    const stage = stages[index];
    if (stage === undefined) return false;
    const known = stage.decided.get(element);
    if (known !== undefined) return known;
    let result = stage.test(element);
    if (result && index > 0) {
      if (stage.combinator === '>' || stage.combinator === '+') {
        const neighbour = stage.combinator === '>' ? parentOf(element) : previousOf(element);
        result = neighbour !== null && matchesUpTo(index - 1, neighbour);
      } else {
        result = someReachable(index - 1, element, stage.combinator === '~' ? previousOf : parentOf);
      }
    }
    stage.decided.set(element, result);
    return result;
  };

  return (element) => matchesUpTo(stages.length - 1, element);
}
