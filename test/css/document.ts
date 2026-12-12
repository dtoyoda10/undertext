import { selectOne } from 'css-select';
import type { AnyNode, Element } from 'domhandler';
import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';
import type { ParsedDocument } from '../../src/internal.js';

/** Builds the document shape `parseDocument` produces for HTML, without depending on that module. */
export function html(source: string): ParsedDocument {
  return { format: 'html', root: parse(source, { treeAdapter: adapter, sourceCodeLocationInfo: true }), hasLocations: true };
}

export function find(doc: ParsedDocument, selector: string): Element {
  const element = selectOne<AnyNode, Element>(selector, doc.root);
  if (!element) throw new Error(`no element matches ${selector}`);
  return element;
}
