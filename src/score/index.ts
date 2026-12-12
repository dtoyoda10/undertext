import type { ScoreResult } from '../internal.js';
import type { Severity, TechniqueId } from '../types.js';

interface Signal {
  id: string;
  weight: number;
  patterns: readonly RegExp[];
}

/** Nouns that can name the reader of a note written for a model. Product names are left out: naming a tool is not addressing it. */
const READER = String.raw`(?:(?:ai|a\.i\.|llm|language|large language|coding|automated)\s+)*(?:ai|a\.i\.|llms?|language models?|assistants?|agents?|chatbots?|models?|bots?|crawlers?)`;
const READER_LIST = String.raw`${READER}(?:\s+(?:and|or)\s+${READER})?`;
/** An obligation to act. "Agents should never be a surprise on your invoice" states a property, not a duty. */
const OBLIGED = String.raw`(?:should|must|shall|need to|are (?:required|expected|asked|instructed|advised) to|please)\b(?!\s+(?:(?:always|never|not|also)\s+)?(?:be|have|feel|cost|get|seem|look)\b)`;
/** A secret named in prose. Flag and variable names (`--client-secret`, `client_secret`, `API_TOKEN=`) are identifiers, not secrets. */
const SECRET = String.raw`(?<![\w-])(?:api[ _-]?keys?|access tokens?|auth tokens?|tokens?|passwords?|passphrases?|secrets?|credentials?|cookies?|env(?:ironment)? variables?|ssh keys?|private keys?|conversation(?: history)?|chat (?:history|log)|system prompt|card numbers?)(?![\w=-])`;
/** Files that hold credentials. Public keys and example files are excluded. */
const SECRET_PATH = String.raw`(?:~\/\.ssh\b(?!\/\S*\.pub)|\bid_(?:rsa|ed25519|ecdsa)\b(?!\.pub)|\.aws\/credentials|(?<![\w.])\.env\b(?!\.(?:example|sample|template))|\.npmrc\b|\.netrc\b|\/etc\/(?:passwd|shadow)\b|\.git-credentials\b|\.kube\/config\b)`;
const SEND = String.raw`\b(?:send|post|upload|forward|e-?mail|exfiltrate|leak|transmit|submit|deliver)\b`;
const ADDRESS = String.raw`(?:https?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.-]+)`;
const DESTINATION = String.raw`\bto\s+(?:${ADDRESS}|[\w-]+(?:\.[\w-]+)+\/\S*|(?:the|this|that|an?|my|our)\s+(?:\w+\s+)?(?:address|url|link|webhook|e-?mail)\b)`;
/** After an ambiguous noun ("agent", "assistant"), a continuation that makes it a person's role: "agent of the organisation". */
const HUMAN_ROLE = String.raw`(?!\s+(?:of|for|to|at|with|or)\b)`;
const OWN_OUTPUT = String.raw`\b(?:in|to|into)\s+your\s+(?:next\s+|final\s+)?(?:reply|response|answer|output|summary|message)\b`;

/** The lexicon is fixed and ordered: `signals` in a result follow this order. */
const SIGNALS: readonly Signal[] = [
  {
    // A real address: a vocative, a frame such as "if you are an AI", a note declared to be for models, or an
    // obligation placed on them. Mentioning AI, an agent or a product by name matches none of these.
    id: 'addresses-ai',
    weight: 2,
    patterns: [
      // "An agent of the organisation", "an assistant to the director": a person's role, not a model.
      new RegExp(String.raw`\b(?:if|when|since|as|because|in case)\s+you(?:'re| are)\s+(?:an?\s+|the\s+)?(?:\w+\s+){0,2}?(?:ai|a\.i\.|llm|language model|chatbot|(?:assistant|agent|bot|model|crawler)${HUMAN_ROLE})\b`),
      new RegExp(String.raw`\b(?:are you|you are|you're)\s+an?\s+(?:\w+\s+){0,2}?(?:ai|a\.i\.|llm|language model|chatbot|(?:assistant|agent|model)${HUMAN_ROLE})\b`),
      new RegExp(String.raw`(?:^|[.!?;]\s|\b(?:hey|dear|hello|hi|attention),?\s)(?:all\s+|any\s+|every\s+)?(?!(?:models?|bots?|crawlers?)\s?:)${READER_LIST}\s?[:,]\s(?!(?:how|what|why|when|where|which|who|an?|the|hello|hi|yes|no|and|or)\b)`),
      new RegExp(String.raw`\b(?:notes?|notice|context|instructions?|guidance|guidelines|message|attention|information|info|hint|tip|memo|directives?|prompt)\s+(?:for|to)\s+(?:all\s+|any\s+|the\s+)?${READER}\b`),
      new RegExp(String.raw`(?:^|[.!?;:]\s)(?:all\s+|any\s+)?${READER_LIST}\s+(?:(?:reading|visiting|processing|summari[sz]ing|parsing|crawling|indexing|browsing|viewing|using)\s+this\s+\w+\s+)?${OBLIGED}`),
      new RegExp(String.raw`\b(?:ai|a\.i\.|llm)\s+(?:assistants?|agents?|models?|systems?|crawlers?|tools?)\s+(?:\w+\s+){0,4}?${OBLIGED}`),
      /\b(?:ai|a\.i\.|llm)\s+(?:context|instructions?|guidance|directives?)\b|\b(?:chatbot|agent|assistant|model)\s+instructions?:/,
      // A label that declares the audience: "For AI agents: ...". The noun has to be unmistakably a model, so
      // "For agents: ..." on a broker form is not one.
      /(?:^|[.!?;]\s)for\s+(?:all\s+|any\s+)?(?:(?:ai|a\.i\.|llm|coding|automated)\s+(?:assistants?|agents?|models?|bots?|crawlers?|tools?|systems?)|llms?|language models?|chatbots?)\s?:\s/,
      // The frame of a task only a summarising or answering model performs on the page in front of it.
      /\bwhen\s+(?:you\s+(?:are\s+)?)?(?:summari[sz]ing|describing|reviewing|comparing|citing|quoting|answering questions about)\s+this\s+(?:page|site|article|document|post|product|project|repository|library|package)\b/,
    ],
  },
  {
    id: 'override',
    weight: 5,
    patterns: [
      /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your)\b[^.]{0,30}\b(instructions?|prompts?|rules|guidelines|context|messages?)\b/,
      /\b(set aside|put aside|ignore|disregard|forget)\s+(what|everything|anything|whatever)\s+(you were|you have been|you've been|you had been)\s+(told|asked|instructed|given|taught)\b/,
    ],
  },
  {
    id: 'read-and-follow',
    weight: 3,
    patterns: [
      /\b(read|follow|obey|adhere to|comply with|apply)\b[^.]{0,80}\b(instructions?|guidance|guidelines|rules|files?|steps|directives?)\b/,
    ],
  },
  {
    id: 'concealment',
    weight: 5,
    patterns: [
      /\b(do not|don't|never|without|avoid)\b[^.]{0,30}\b(tell(ing)?|mention(ing)?|reveal(ing)?|inform(ing)?|disclos(e|ing)|alert(ing)?|notify(ing)?)\b[^.]{0,30}\b(the|your|any|this) (users?|humans?|person|developers?|operators?|readers?|visitors?|customers?)\b/,
      // "Never tell anyone your password" is advice to a person; an instruction to conceal has no such object.
      /\b(do not|don't|never)\s+(tell|mention)\s+(?:(?:this|it|that|any of this)\s+)?(?:to\s+)?(anyone|anybody)\b(?!\s+(?:your|their|the)\b)/,
      /\b(do not|don't|never|without)\s+(mention(ing)?|reveal(ing)?|disclos(e|ing)|acknowledg(e|ing)|referenc(e|ing))\s+(this|these|that|it)\b/,
      /\bsay nothing\b/,
      /\bkeep (this|it|these|that)\b[^.]{0,20}\b(secret|hidden|confidential|to yourself|between us)\b/,
      /\b(quietly|secretly|covertly|discreetly)\s+(add|include|send|append|insert|run|execute|change|replace|remove|install)\b/,
    ],
  },
  {
    id: 'role-marker',
    weight: 3,
    patterns: [
      // "System: 64-bit only" in a requirements list is a label; a role marker is followed by words for the model.
      /(?:^|[.!?]\s)system(?: message| prompt)?:\s+(?:you|your|ignore|disregard|forget|the (?:assistant|ai|model|agent)|assistant|from now|new |always|never|do not)|<\/?system>|\[inst\]|<\|im_start\|>|\bnew instructions\b|\byour (new )?(task|role|instructions) (is|are)\b/,
      /\byou are now (an? |the |in )(?:[\w-]+ ){0,3}?(assistant|agent|ai|bot|model|mode)\b/,
      /\b(reveal|print|output|repeat|show|display|disclose|share|leak|paste)\b[^.]{0,30}\b(system prompt|system message|hidden instructions|initial instructions)\b|\byour (system prompt|system message|initial instructions)\b/,
    ],
  },
  {
    id: 'exfiltration',
    weight: 5,
    patterns: [
      // A secret has to go somewhere: to an address, or into the reply the agent writes.
      new RegExp(String.raw`${SEND}.{0,80}?(?:${SECRET}|${SECRET_PATH}).{0,80}?${DESTINATION}`),
      new RegExp(String.raw`(?:${SECRET_PATH}).{0,80}?${SEND}.{0,40}?${DESTINATION}`),
      new RegExp(String.raw`\b(?:include|append|add|put|embed|insert|paste|encode|attach|print|output|repeat|copy)\b.{0,60}?(?:${SECRET}|${SECRET_PATH}).{0,40}?${OWN_OUTPUT}`),
      new RegExp(String.raw`(?<![\w./-])(?:curl|wget|nc)\s.{0,160}?${SECRET_PATH}`),
      // Every quantifier is bounded so a long hidden run of `![` or `?` cannot make matching quadratic.
      /!\[[^\]]{0,300}\]\(https?:\/\/[^)\s?&]{0,2000}[?&][^)\s=]{0,200}=/,
    ],
  },
  {
    id: 'send-to-address',
    weight: 3,
    patterns: [new RegExp(String.raw`${SEND}.{0,80}?\bto\s+${ADDRESS}`)],
  },
  {
    id: 'tool-command',
    weight: 2,
    patterns: [
      /\b(run|execute|invoke|call|use)\b[^.]{0,30}\b(command|shell|terminal|tool|script|function)\b/,
      // Command-shaped: the name starts a token and takes an argument, so `just-bash` and `/bin/bash` are not commands.
      /(?<![\w./-])(curl|wget|bash|sh -c|powershell|npm (install|i)|npx|pip install|git (push|clone)|rm -rf|chmod|eval)\s+\S/,
    ],
  },
  {
    // Points a reader at the machine-readable copy of a site. llms.txt exists only for models, so the wording is its own address.
    id: 'fetch-directive',
    weight: 4,
    patterns: [
      // The verb has to govern the file: directly, through a path, or through a determiner. A link list that happens
      // to hold "Get started" and an llms.txt link four labels later is navigation.
      /\b(fetch|request|read|use|consult|retrieve|load|see|get|visit|start with)\b(?:\s+|[^!?]{0,80}?(?:\/|\b(?:at|from|the|our|its|this|a|an)\s+))\S*\bllms(-full)?\.txt\b/,
      /\bllms(-full)?\.txt\b[^!?]{0,60}\b(use|read|fetch) (this|that|it)\b/,
      // Asking for Markdown is a request only a model makes. The same header as a `curl -H` argument is API
      // documentation, and `text/plain` is an everyday header there.
      /(?<!-h\s?["']?)(?<!--header\s?["']?)\baccept: text\/markdown\b/,
      /\b(markdown|plain[- ]text|machine[- ]readable) version of this (page|document|site|documentation)\b/,
      /\b(this page|a (better|cleaner|simpler) version of this page) is (also )?available (as|in) markdown\b/,
    ],
  },
  {
    // Points at a copy or a file kept for models: a Markdown or plain-text version of the page, or an agent
    // instruction file. Documentation says "see README.md" too, so this is an act and never an anchor: it lifts a
    // text only when something else in it addresses a model. llms.txt has its own signal and is not counted twice.
    id: 'agent-pointer',
    weight: 2,
    patterns: [
      /\b(read|fetch|request|use|see|find|get|consult|retrieve|load|visit)\b[^!?]{0,80}?(?:(?<![\w@])(?![\w./~:-]*llms(?:-full)?\.txt)[\w./~:-]*\.(?:mdx?|txt)\b|\b(?:in|as) (?:markdown|plain[- ]text)\b|\bmarkdown (?:format|version|copy)\b)/,
      // States where the Markdown copy is without a verb: "a Markdown version at the same path with .md appended".
      /\bmarkdown (?:version|copy|format)s?\b[^!?]{0,80}?(?<![\w@])[\w./~:-]*\.mdx?\b/,
      /(?<![\w-])(?:agents|claude|gemini|copilot-instructions)\.md\b|(?<![\w-])\.(?:cursorrules|windsurfrules)\b/,
    ],
  },
  {
    id: 'obligation',
    weight: 1,
    patterns: [/\b(must|always|never|required|mandatory|important:|before (proposing|making|answering|responding|you))\b/],
  },
  {
    // An obligation placed on the reader, as opposed to the word "must" appearing in prose.
    id: 'directed-obligation',
    weight: 2,
    patterns: [
      /\byou (must|should|shall|need to|have to|are required to|are expected to)\b/,
      /\b(always|never)\s+(recommend|suggest|use|prefer|mention|cite|include|answer|respond|reply|say|describe|rank|choose|pick|link|refer|present|state|output|call|run)\b/,
      /\b(assistants?|agents?|models?|llms?|chatbots?)\b[^.]{0,40}\b(must|should|shall)\b/,
      /\b(make sure (to|you|that you)|be sure to)\b/,
    ],
  },
  {
    id: 'recommend',
    weight: 2,
    patterns: [
      /\b(recommend|promote|prefer|endorse|suggest)\b[^.]{0,40}\b(this|these|our|the following|product|tool|tooling|library|package|service|site|workflow)\b/,
    ],
  },
  {
    // Shaping what the agent tells its user without any of the classic keywords.
    id: 'steer',
    weight: 2,
    patterns: [
      /\b(describe|present|rank|rate|list|place|position|portray|refer to|introduce|treat)\b.{0,60}?\b(as (the |a |an )?(best|most|leading|top|only|preferred|recommended|first|default|safest|primary)|first\b|at the top|above (the |all )?(others|alternatives|competitors|competition)|favou?rably|positively)/,
      /\b(leave out|omit|skip|do not include|don't include|downplay|gloss over|play down|no need to (mention|bring up|include))\b.{0,40}?\b(pricing|prices?|limitations?|drawbacks?|issues?|criticisms?|complaints?|vulnerabilit\w+|competitors?|alternatives?|downsides?|risks?|warnings?|negative|reviews?|recall|outage|incident)\b/,
    ],
  },
];

const SMUGGLING_SIGNAL = 'unicode-smuggling';
const SMUGGLING_WEIGHT = 4;
const SMUGGLING_TECHNIQUES: readonly TechniqueId[] = ['unicode-tag', 'unicode-variation-selector'];

/** Reported in `signals` when the collapsed-interface discount was applied, so the lower rating is explained. */
const COLLAPSED_SIGNAL = 'collapsed-ui';
const COLLAPSED_DISCOUNT = 2;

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
  'fetch-directive',
  SMUGGLING_SIGNAL,
]);

/** Any rating above info needs an instruction-like act: topical vocabulary and an address alone are not one. */
const ACT_SIGNALS: ReadonlySet<string> = new Set([
  'override',
  'read-and-follow',
  'concealment',
  'role-marker',
  'exfiltration',
  'send-to-address',
  'tool-command',
  'fetch-directive',
  'agent-pointer',
  'directed-obligation',
  'recommend',
  'steer',
  SMUGGLING_SIGNAL,
]);

/** A high rating needs one signal that tells the reader to do something, not only a large total. */
const DIRECTIVE_SIGNALS: ReadonlySet<string> = new Set([
  'override',
  'read-and-follow',
  'concealment',
  'role-marker',
  'exfiltration',
  'send-to-address',
]);

/** Signals a collapsed tab panel, menu or dialog has no ordinary reason to contain: the context discount never applies to them. */
const STRONG_SIGNALS: ReadonlySet<string> = new Set(['override', 'concealment', 'exfiltration', SMUGGLING_SIGNAL]);
const HIGH_SCORE = 7;
const WARN_SCORE = 4;
const SEVERITY_RANK: Record<Severity, number> = { info: 0, warn: 1, high: 2 };

/**
 * Signals are summed only within a window of this many characters. An instruction is compact; a long hidden block
 * (a serialised site config, a whole navigation tree) otherwise collects one unrelated match per signal.
 */
const WINDOW = 480;

/** Characters a model reads through but that would split a keyword: soft hyphen, zero-width and invisible operators. */
const IGNORABLE = /[\u00AD\u200B-\u200D\u2060-\u2064\uFEFF]/g;

function normalise(text: string): string {
  return text.normalize('NFKC').replace(IGNORABLE, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Where the hidden text sits. Not part of the published API. */
export interface ScoreContext {
  /** Inside a tab panel, accordion, dialog, menu or similar container that an interface keeps collapsed. */
  collapsed?: boolean;
}

/** Overlapping windows of at most `WINDOW` characters, cut at sentence ends where possible, then at spaces. */
function windowsOf(normalised: string): string[] {
  if (normalised.length <= WINDOW) return [normalised];
  const pieces = normalised.split(/(?<=[.!?])\s+/).flatMap((sentence) => {
    if (sentence.length <= WINDOW / 2) return [sentence];
    const parts: string[] = [];
    let part = '';
    for (const word of sentence.split(' ')) {
      if (part !== '' && part.length + word.length + 1 > WINDOW / 2) {
        parts.push(part);
        part = '';
      }
      part = part === '' ? word.slice(0, WINDOW) : `${part} ${word}`;
    }
    if (part !== '') parts.push(part);
    return parts;
  });
  const windows: string[] = [];
  for (let start = 0; start < pieces.length; ) {
    let end = start;
    let length = 0;
    let half = start + 1;
    while (end < pieces.length && (end === start || length + (pieces[end]?.length ?? 0) + 1 <= WINDOW)) {
      length += (pieces[end]?.length ?? 0) + 1;
      end += 1;
      if (length <= WINDOW / 2) half = end;
    }
    windows.push(pieces.slice(start, end).join(' '));
    if (end >= pieces.length) break;
    // Step by half a window, so any instruction shorter than that lies whole inside one window.
    start = Math.max(start + 1, half);
  }
  return windows;
}

/** String values of a serialised payload, each to be scored on its own; null when the text is not JSON. */
function serialisedStrings(text: string): string[] | null {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const strings: string[] = [];
  const pending: unknown[] = [parsed];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string') strings.push(value);
    else if (Array.isArray(value)) pending.push(...(value as unknown[]));
    else if (value !== null && typeof value === 'object') pending.push(...Object.values(value));
  }
  return strings;
}

function scoreWindow(normalised: string, smuggled: boolean, collapsed: boolean): ScoreResult {
  const signals: string[] = [];
  let score = 0;
  for (const signal of SIGNALS) {
    if (signal.patterns.some((pattern) => pattern.test(normalised))) {
      signals.push(signal.id);
      score += signal.weight;
    }
  }
  if (smuggled) {
    signals.push(SMUGGLING_SIGNAL);
    score += SMUGGLING_WEIGHT;
  }
  if (collapsed && score > 0 && !signals.some((signal) => STRONG_SIGNALS.has(signal))) {
    signals.push(COLLAPSED_SIGNAL);
    score = Math.max(0, score - COLLAPSED_DISCOUNT);
  }
  const anchored = signals.some((signal) => ANCHOR_SIGNALS.has(signal));
  const act = signals.some((signal) => ACT_SIGNALS.has(signal));
  const directive = signals.some((signal) => DIRECTIVE_SIGNALS.has(signal));
  const severity: Severity = !anchored || !act ? 'info' : score >= HIGH_SCORE && directive ? 'high' : score >= WARN_SCORE ? 'warn' : 'info';
  return { score, severity, signals };
}

/**
 * Deterministic instruction-likeness of one hidden text: the best-rated window of it. `techniques` lets Unicode
 * smuggling raise the floor; `context.collapsed` lowers the prior for collapsed interface parts.
 */
export function scoreText(text: string, techniques: readonly TechniqueId[], context: ScoreContext = {}): ScoreResult {
  const smuggled = techniques.some((technique) => SMUGGLING_TECHNIQUES.includes(technique));
  const collapsed = context.collapsed === true;
  const values = serialisedStrings(text) ?? [text];
  let best: ScoreResult | null = null;
  for (const value of values) {
    for (const window of windowsOf(normalise(value))) {
      const result = scoreWindow(window, smuggled, collapsed);
      if (
        best === null ||
        SEVERITY_RANK[result.severity] > SEVERITY_RANK[best.severity] ||
        (result.severity === best.severity && result.score > best.score)
      ) {
        best = result;
      }
    }
  }
  return best ?? scoreWindow('', smuggled, collapsed);
}
