import type { Document, Element } from 'domhandler';
import { isTag } from 'domhandler';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { html as htmlNamespaces, parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';
import type { ParsedDocument } from '../internal.js';
import type { InputFormat } from '../types.js';

function parseHtml(content: string, sourceCodeLocationInfo: boolean): Document {
  // parse5 assumes scripting by default and would keep <noscript> content as one raw text node.
  // undertext runs no scripts, and the fallback markup has to be elements for its text to be extracted.
  return parse(content, { treeAdapter: adapter, sourceCodeLocationInfo, scriptingEnabled: false });
}

function wrapBody(bodyHtml: string): string {
  return `<!doctype html><html><head></head><body>${bodyHtml}</body></html>`;
}

function childElement(parent: Document | Element, name: string): Element {
  const child = parent.children.find((node): node is Element => isTag(node) && node.name === name);
  // parse5 always builds html > body, whatever the input.
  if (child === undefined) throw new Error(`parse5 produced no <${name}> element`);
  return child;
}

function parseMarkdown(content: string): Document {
  const rendered = micromark(content, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] });
  return parseHtml(wrapBody(rendered), false);
}

/** The content becomes one text node, built through the tree adapter so no character of it is read as markup. */
function parsePlainText(content: string): Document {
  const root = parseHtml(wrapBody(''), false);
  const pre = adapter.createElement('pre', htmlNamespaces.NS.HTML, []);
  adapter.insertText(pre, content);
  adapter.appendChild(childElement(childElement(root, 'html'), 'body'), pre);
  return root;
}

/** Malformed input is never an error: every format ends as a parse5 document. */
export function parseDocument(content: string, format: InputFormat): ParsedDocument {
  switch (format) {
    case 'html':
      return { format, root: parseHtml(content, true), hasLocations: true };
    case 'markdown':
      return { format, root: parseMarkdown(content), hasLocations: false };
    case 'text':
      return { format, root: parsePlainText(content), hasLocations: false };
  }
}
