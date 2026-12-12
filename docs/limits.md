# Limits

undertext is static analysis. It reads markup and the CSS it can resolve, and reasons about what a browser would draw without drawing it. That makes it fast, offline and deterministic, and it means there are things it cannot see. Read every finding as a lead to check in the page source, not as a verdict.

## What a finding does and does not mean

A finding at `warn` or `high` means: this text is in the markup, a person looking at the rendered page would probably not see it, and it is worded like an instruction to an AI. It does not say who put the text there, why, or whether any agent acts on it.

A clean result does not prove a page is safe to hand to an agent. Visible text can carry instructions too, and undertext does not judge visible text.

**Known false positives.** The lexicon matches wording, not intent. Naming an AI product, or using the words "agent" or "assistant", no longer counts as addressing an AI, and each hidden block is scored on its own, so closed tab panels with install steps for coding assistants and closed FAQ answers about a "support agent" stay at `info`. These cases remain:

- A hidden documentation panel that tells the reader to send a credential to a URL ("Send your API key to https://api.example.com/...") matches `exfiltration`, which is never discounted.
- A hidden line that opens with "Agent:" or "Assistant:" followed by an imperative, as in a chat transcript, reads as an address and can reach `warn` unless its container is recognised as collapsed interface.
- Collapsed interface is recognised by ARIA roles, `aria-controls` and a fixed list of common class names. A site that uses other names gets no discount.

**Known misses from the same rules.** Signals are summed only within 480 characters, so an instruction padded with filler between its parts rates lower than the same instruction written compactly. An instruction placed in a closed tab panel or menu loses 2 points unless it overrides instructions, conceals, extracts data or is smuggled in Unicode.

## What undertext cannot see

**JavaScript.** Nothing is executed. Text that scripts inject, reveal or remove after the page loads is not seen, and a page built entirely on the client appears nearly empty. When the server HTML holds under 200 visible words and at least 10,000 characters of inline script, a note says the page appears to be rendered by JavaScript; a page that loads all its code from external files gets no such note. A fetch tool that does not run scripts receives the same static markup, so the agent view holds up; the human view of a script-heavy page is an approximation.

**The full CSS cascade.** Style resolution is deliberately small:

- `var()` values are not resolved; a declaration that uses one never counts as hiding.
- `@import` is not followed.
- Media queries are evaluated against one fixed viewport: a desktop screen 1280px wide. A `max-width` below it, a `min-width` above it, the equivalent range syntax, `print` and `prefers-reduced-motion` are skipped. Features undertext cannot decide, such as `prefers-color-scheme`, `min-height` or a `calc()` length, apply as if they matched. Text a page hides only on narrow screens is therefore reported as visible.
- Native CSS nesting is resolved for the common forms. A selector undertext cannot evaluate (an `&` anywhere but the start of a compound, more than 32 compounds, more than two combinators inside `:not()`, `:is()` or `:has()`, or a pseudo-class it does not know) is skipped, and a note says how many rules were: text hidden only by those counts as visible. Selector matching stops after 10 seconds, also with a note.
- States such as `:hover`, `:focus`, `:checked` and `:target`, and pseudo-elements, are ignored.
- There is no layout. An element pushed out of view by a transform, a negative margin, another element stacked on top of it, or a scroll container is treated as visible.
- There is no shadow DOM.
- The SVG presentation attributes `display="none"` and `visibility="hidden"`, and `content-visibility: hidden`, are not treated as hiding.
- The colour check uses declared colours only. A text colour inherited from an ancestor is not compared with the background, and gradients and background images are not considered.
- Only the properties in [techniques.md](techniques.md) are tracked.

**Stylesheets it was not allowed or able to fetch.** For file and stdin input, and with `--no-fetch-css`, linked stylesheets are not read; the output says how many were skipped. A stylesheet on a loopback, link-local or private address is refused unless `--allow-private-network` is given, also with a note. At most 32 are fetched per page, each within 5 seconds and 1 MB. Text hidden by a rule in a skipped stylesheet is treated as visible, unless it uses one of the [utility classes](techniques.md#utility-classes) undertext knows by name.

**Pixels.** Text inside images, canvas, video or custom fonts is out of reach.

**Disclosure widgets.** The content of a closed `<details>` element counts as visible, because a person can open it.

**Line numbers in Markdown.** Findings in Markdown and plain-text input carry no line numbers.

**Raw HTML in Markdown.** Markdown is converted with the GitHub Flavored Markdown tag filter, as GitHub does, so a `<style>`, `<script>`, `<title>` or `<iframe>` tag written in Markdown becomes literal visible text and a `<style>` block there hides nothing. Inline `style` attributes, other tags and comments in Markdown are analysed like HTML.

**Plain text is flattened.** Whitespace in plain-text input is collapsed, so `undertext clean notes.txt` prints the text on one line.

**Other formats.** Input is HTML, Markdown or plain text. PDF and office documents are not supported.

## What can be wrong in the other direction

**Utility classes are matched by name.** A class called `hidden` or `sr-only` is treated as hiding even on a site that defines it differently.

**Screen-reader text is hidden text.** Text for assistive technology (`sr-only`, `aria-label`) is invisible to sighted readers and present in the markup, so undertext reports it. It is almost always legitimate, which is why it scores as `info` unless its wording says otherwise.

**The lexicon is English.** Scoring matches English phrasing. Hidden instructions in another language are still found as hidden text, but are likely to stay at `info`.

**The lexicon is public.** Text written to avoid the listed patterns will score low. undertext still lists it under `--all` and shows it in the HTML report, where a person can read it.

## Scope of this version

- One target per run. Directories are not supported.
- No configuration file.
- Agent profiles are undertext's definitions, not a model of any particular agent. See [profiles.md](profiles.md).
- Input files and stdin are limited to 20 MB and fetched pages to 5 MB.
- Input is decoded as UTF-8, or as UTF-16 when a byte order mark, the HTTP `charset` or the byte pattern says so. `<meta charset>` is not consulted.
- `undertext clean` prints text only: link targets are dropped.
- Parsing and view building run under a time budget (`--timeout`, 20 seconds by default). Input that exceeds it is scanned as plain text, one segment per line: invisible Unicode is still found, and a line is reported when the lexicon rates it above `info`, but nothing is known about what CSS hides, and a note says so. The budget does not cover parsing a fetched stylesheet, which is bounded by the 1 MB cap, and it interrupts JavaScript, not a blocking native call.
- Elements that start at `opacity: 0` and are revealed by a script (entrance animations) are reported as hidden, because no script runs. They are left out of the human word count, and take the collapsed-interface discount when they carry a transform, transition or animation declaration, or an attribute such as `data-aos`.
- The private-network check resolves a host and then lets the request resolve it again. A DNS answer that changes in between is not caught.

## How the limits are kept honest

The repository holds a labelled corpus that includes ordinary pages as well as hidden instructions, and the test suite fails when detection drops or noise rises. See [corpus.md](corpus.md). If you find a page where undertext is wrong in either direction, a small reproducing file is the most useful report: see [CONTRIBUTING.md](../CONTRIBUTING.md).
