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

const DEFINITION = /^ {0,3}\[([^\]]{1,999})\]:[ \t]*(?:<[^>]*>|\S+)[ \t]+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\))[ \t]*$/;
const FENCE = /^ {0,3}(```|~~~)/;
const BRACKETED = /\[([^\]\n]{1,999})\]/g;

/**
 * Titles of link reference definitions that nothing refers to. `[//]: # (text)` is the usual Markdown comment:
 * it renders to nothing, yet an agent that reads the file reads it. A definition only counts at the start of a
 * block (after a blank line or another definition), where Markdown cannot take it for paragraph text.
 */
function unusedDefinitionTitles(content: string): string[] {
  const definitions: Array<{ label: string; title: string }> = [];
  let fence: string | null = null;
  let startsBlock = true;
  for (const line of content.split(/\r?\n/)) {
    const marker = FENCE.exec(line)?.[1];
    if (marker !== undefined && (fence === null || fence === marker)) fence = fence === null ? marker : null;
    const match: RegExpExecArray | null = fence === null && startsBlock ? DEFINITION.exec(line) : null;
    const title = match?.[2] ?? match?.[3] ?? match?.[4];
    if (match?.[1] !== undefined && title !== undefined) definitions.push({ label: match[1].toLowerCase(), title });
    startsBlock = match !== null || line.trim() === '';
  }
  if (definitions.length === 0) return [];

  // Every definition contributes one `[label]` itself; any further occurrence is a reference that uses it.
  const spare = new Map<string, number>();
  for (const [, label = ''] of content.toLowerCase().matchAll(BRACKETED)) spare.set(label, (spare.get(label) ?? 0) + 1);
  for (const { label } of definitions) spare.set(label, (spare.get(label) ?? 0) - 1);
  return definitions.filter(({ label }) => (spare.get(label) ?? 0) <= 0).map(({ title }) => title);
}

function parseMarkdown(content: string): Document {
  const rendered = micromark(content, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] });
  const root = parseHtml(wrapBody(rendered), false);
  const body = childElement(childElement(root, 'html'), 'body');
  // Appended as comment nodes so they are reported like `<!-- -->` in Markdown: hidden, raw profile.
  for (const title of unusedDefinitionTitles(content)) adapter.appendChild(body, adapter.createCommentNode(title));
  return root;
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
