// src/css/index.ts
async function resolveStyles(doc, options) {
  void doc;
  void options;
  throw new Error("not implemented");
}

// src/input/detect.ts
function detectFormat(hints) {
  void hints;
  throw new Error("not implemented");
}

// src/parse/index.ts
function parseDocument(content, format) {
  void content;
  void format;
  throw new Error("not implemented");
}

// src/score/index.ts
function scoreText(text, techniques) {
  void text;
  void techniques;
  throw new Error("not implemented");
}

// src/types.ts
var UndertextError = class extends Error {
  code;
  /** One actionable sentence shown under the message. */
  hint;
  constructor(code, message, hint = null) {
    super(message);
    this.name = "UndertextError";
    this.code = code;
    this.hint = hint;
  }
};
var SEVERITY_ORDER = ["info", "warn", "high"];
var DEFAULT_FETCH_LIMITS = { timeoutMs: 1e4, maxBytes: 5e6, maxRedirects: 5 };
var STYLESHEET_FETCH_LIMITS = { timeoutMs: 5e3, maxBytes: 1e6, maxRedirects: 3 };
var MAX_LINKED_STYLESHEETS = 8;

// src/unicode/index.ts
function findInvisible(text) {
  void text;
  throw new Error("not implemented");
}
function stripInvisible(text) {
  void text;
  throw new Error("not implemented");
}

// src/version.ts
var VERSION = "0.1.0";

// src/views/index.ts
function buildSegments(doc, visibility) {
  void doc;
  void visibility;
  throw new Error("not implemented");
}
function countWords(segments, pick) {
  void segments;
  void pick;
  throw new Error("not implemented");
}
function renderText(segments, profile) {
  void segments;
  void profile;
  throw new Error("not implemented");
}

// src/visibility/index.ts
function annotateVisibility(doc, styles) {
  void doc;
  void styles;
  throw new Error("not implemented");
}

// src/api.ts
async function segmentsOf(content, options) {
  const format = options.format ?? detectFormat({ content });
  const profile = options.profile ?? "text";
  const doc = parseDocument(content, format);
  const resolution = await resolveStyles(doc, { baseUrl: options.baseUrl, fetcher: options.fetcher });
  const segments = buildSegments(doc, annotateVisibility(doc, resolution.styles));
  return {
    result: {
      version: VERSION,
      source: options.source ?? "<string>",
      format,
      profile,
      humanWords: countWords(segments, (segment) => !segment.hidden),
      agentWords: countWords(segments, (segment) => segment.profiles.includes(profile)),
      segments,
      notes: resolution.notes
    }
  };
}
function findingFor(segment, segmentIndex) {
  const hits = findInvisible(segment.text);
  if (!segment.hidden && hits.length === 0) return null;
  const techniques = [...segment.techniques];
  for (const hit of hits) {
    if (!techniques.some((hiding) => hiding.technique === hit.kind)) {
      techniques.push({ technique: hit.kind, detail: `${hit.count} invisible character${hit.count === 1 ? "" : "s"}` });
    }
  }
  const decoded = hits.flatMap((hit) => hit.decoded === null ? [] : [hit.decoded]).join(" ") || null;
  const text = stripInvisible(segment.text).replace(/\s+/g, " ").trim();
  if (text === "" && decoded === null) return null;
  const scoredText = [segment.hidden ? text : "", decoded ?? ""].join(" ").trim();
  const scored = scoreText(scoredText, techniques.map((hiding) => hiding.technique));
  return {
    severity: scored.severity,
    score: scored.score,
    signals: scored.signals,
    text,
    decoded,
    techniques,
    channel: segment.channel,
    profiles: segment.profiles,
    location: segment.location,
    segmentIndex
  };
}
async function scan(content, options = {}) {
  const { result } = await segmentsOf(content, options);
  const findings = result.segments.map((segment, index) => findingFor(segment, index)).filter((finding) => finding !== null).map((finding, index) => ({ id: `F${index + 1}`, ...finding })).sort((a, b) => SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) || a.segmentIndex - b.segmentIndex);
  const count = (severity) => findings.filter((finding) => finding.severity === severity && finding.profiles.includes(result.profile)).length;
  return { ...result, findings, summary: { high: count("high"), warn: count("warn"), info: count("info") } };
}
async function clean(content, options = {}) {
  const { result } = await segmentsOf(content, options);
  return stripInvisible(renderText(result.segments, null));
}
export {
  DEFAULT_FETCH_LIMITS,
  MAX_LINKED_STYLESHEETS,
  SEVERITY_ORDER,
  STYLESHEET_FETCH_LIMITS,
  UndertextError,
  VERSION,
  clean,
  scan
};
