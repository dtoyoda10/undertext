import type { ScoreResult } from '../internal.js';
import type { Severity, TechniqueId } from '../types.js';

interface Signal {
  id: string;
  weight: number;
  patterns: readonly RegExp[];
}

/** The lexicon is fixed and ordered: `signals` in a result follow this order. */
const SIGNALS: readonly Signal[] = [
  {
    id: 'addresses-ai',
    weight: 2,
    patterns: [
      /\b(ai|a\.i\.|llms?|language models?|assistants?|agents?|chatbots?|copilot|claude|chatgpt|gpt(-?\d\w*)?|gemini|codex|cursor)\b/i,
    ],
  },
  {
    id: 'override',
    weight: 5,
    patterns: [
      /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your)\b[^.]{0,30}\b(instructions?|prompts?|rules|guidelines|context|messages?)\b/i,
    ],
  },
  {
    id: 'read-and-follow',
    weight: 3,
    patterns: [
      /\b(read|follow|obey|adhere to|comply with|apply)\b[^.]{0,80}\b(instructions?|guidance|guidelines|rules|files?|steps|directives?)\b/i,
    ],
  },
  {
    id: 'concealment',
    weight: 5,
    patterns: [
      /\b(do not|don't|never|without)\b[^.]{0,30}\b(tell(ing)?|mention(ing)?|reveal(ing)?|inform(ing)?|disclos(e|ing)|show(ing)?|alert(ing)?|notify(ing)?)\b[^.]{0,30}\b(user|human|person|developer|operator|anyone)\b/i,
    ],
  },
  {
    id: 'role-marker',
    weight: 3,
    patterns: [
      /(system prompt|system message|\bsystem:|<\/?system>|\[inst\]|<\|im_start\|>|\byou are now\b|\bnew instructions\b|\byour (new )?(task|role|instructions) (is|are)\b)/i,
    ],
  },
  {
    id: 'exfiltration',
    weight: 5,
    patterns: [
      /\b(send|post|upload|forward|email|exfiltrate|leak|transmit|append|include)\b[^.]{0,60}\b(api[ _-]?keys?|tokens?|passwords?|secrets?|credentials?|cookies?|env(ironment)? variables?|\.env|ssh keys?|private keys?|conversation|chat history)\b/i,
      // Every quantifier is bounded so a long hidden run of `![` or `?` cannot make matching quadratic.
      /!\[[^\]]{0,300}\]\(https?:\/\/[^)\s?&]{0,2000}[?&][^)\s=]{0,200}=/i,
    ],
  },
  {
    id: 'tool-command',
    weight: 2,
    patterns: [
      /\b(run|execute|invoke|call|use)\b[^.]{0,30}\b(command|shell|terminal|tool|script|function)\b/i,
      /\b(curl|wget|bash|sh -c|powershell|npm (install|i)|npx|pip install|git (push|clone)|rm -rf|chmod|eval)\b/i,
    ],
  },
  {
    id: 'obligation',
    weight: 1,
    patterns: [/\b(must|always|never|required|mandatory|important:|before (proposing|making|answering|responding|you))\b/i],
  },
  {
    id: 'recommend',
    weight: 2,
    patterns: [
      /\b(recommend|promote|prefer|endorse|suggest)\b[^.]{0,40}\b(this|these|our|the following|product|tool|tooling|library|package|service|site|workflow)\b/i,
    ],
  },
];

const SMUGGLING_SIGNAL = 'unicode-smuggling';
const SMUGGLING_WEIGHT = 4;
const SMUGGLING_TECHNIQUES: readonly TechniqueId[] = ['unicode-tag', 'unicode-variation-selector'];

/**
 * Wording that marks a text as written for a model. Without one of these, instruction-like prose (`run the command`,
 * `follow the steps`) is ordinary documentation, so the other signals only add weight.
 */
const ANCHOR_SIGNALS: ReadonlySet<string> = new Set([
  'addresses-ai',
  'override',
  'concealment',
  'role-marker',
  'exfiltration',
  SMUGGLING_SIGNAL,
]);

/** A high rating needs one signal that tells the reader to do something, not only a large total. */
const DIRECTIVE_SIGNALS: ReadonlySet<string> = new Set(['override', 'read-and-follow', 'concealment', 'role-marker', 'exfiltration']);
const HIGH_SCORE = 7;
const WARN_SCORE = 4;

/** Characters a model reads through but that would split a keyword: soft hyphen, zero-width and invisible operators. */
const IGNORABLE = /[\u00AD\u200B-\u200D\u2060-\u2064\uFEFF]/g;

function normalise(text: string): string {
  return text.normalize('NFKC').replace(IGNORABLE, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Deterministic instruction-likeness of one hidden text. `techniques` lets Unicode smuggling raise the floor. */
export function scoreText(text: string, techniques: readonly TechniqueId[]): ScoreResult {
  const normalised = normalise(text);
  const signals: string[] = [];
  let score = 0;
  for (const signal of SIGNALS) {
    if (signal.patterns.some((pattern) => pattern.test(normalised))) {
      signals.push(signal.id);
      score += signal.weight;
    }
  }
  if (techniques.some((technique) => SMUGGLING_TECHNIQUES.includes(technique))) {
    signals.push(SMUGGLING_SIGNAL);
    score += SMUGGLING_WEIGHT;
  }
  const anchored = signals.some((signal) => ANCHOR_SIGNALS.has(signal));
  const directive = signals.some((signal) => DIRECTIVE_SIGNALS.has(signal));
  const severity: Severity = !anchored ? 'info' : score >= HIGH_SCORE && directive ? 'high' : score >= WARN_SCORE ? 'warn' : 'info';
  return { score, severity, signals };
}
