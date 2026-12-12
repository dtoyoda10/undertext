# Changelog

All notable changes to undertext are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-12

First release.

### Added

- `undertext <target>`: scans a URL, a file or stdin and reports the text a page hides from a person and hands to an agent, quoted and labelled by how it was hidden.
- Static visibility model: the `hidden` attribute, `display: none`, `visibility: hidden`, zero opacity, zero font size, off-screen positioning, negative text indent, clipping, zero size with hidden overflow, text the same colour as its background, well-known utility classes, `<template>`, `<noscript>`, comments, attributes and meta tags, with hiding inherited down the tree.
- Style resolution without a browser: inline styles, `<style>` elements and linked stylesheets, with selector matching, specificity, source order and `!important`. Linked stylesheets are fetched only for URL targets, within fixed caps; `--no-fetch-css` turns that off.
- Private-network guard: every stylesheet and redirect host is resolved before the request, and loopback, link-local, private and reserved addresses are refused unless `--allow-private-network` is given. A local target named on the command line stays reachable. Refusals are reported as one note.
- Time budget: `--timeout <seconds>` (default 20) and the `timeoutMs` library option bound parsing and view building. Past the budget the input is scanned as plain text and a note says so.
- Invisible Unicode detection in HTML, Markdown and plain text: zero-width characters, bidi overrides and isolates, and text smuggled in tag characters or variation selectors, decoded back to readable text.
- Deterministic scoring of hidden text against a fixed lexicon, giving `info`, `warn` or `high`. The default output lists `warn` and above; `--all` lists everything.
- Scoring that separates addressing an AI from mentioning one: `warn` and `high` need wording aimed at a model and an instruction-like act. Each hidden block is scored on its own, signals are summed within 480 characters, a serialised JSON payload is scored one string at a time, hidden text in a closed tab panel, accordion, dialog or menu is discounted (`collapsed-ui`), and hidden text that repeats visible text stays at `info` (`duplicates-visible`).
- A truthful count line: `No hidden text addresses an AI agent.` is printed only when no hidden text in the profile addresses an AI. When hidden text does but stays at `info`, the terminal and the HTML report say `1 hidden block addresses AI agents without instructing them (info).`, and the JSON summary counts it in `addressesAi`.
- A pointer signal (`agent-pointer`) for hidden text that sends a model to a Markdown or plain-text copy by path, or lists agent instruction files such as `AGENTS.md` and `CLAUDE.md`. It lifts a text to `warn` only together with wording that addresses a model.
- A label that declares the audience, such as `For AI agents:`, counts as addressing a model, and a statement of where the Markdown copy is (`a Markdown version at the same path with .md appended`) counts as a pointer. `For agents:` on its own does not.
- Page requests send a browser-like `Accept` header with `text/html` first, and stylesheet requests ask for `text/css`. When a URL still answers with something other than HTML, a note names the content type that was analysed.
- A note when a page appears to be rendered by JavaScript: under 200 visible words in the server HTML and at least 10,000 characters of inline script.
- `--json` caps each finding's and segment's `text` at 2,000 characters; `textLength` holds the full length.
- Signals for hidden pointers to `llms.txt` and Markdown copies (`fetch-directive`), requests to send something to an address (`send-to-address`), obligations placed on a model (`directed-obligation`) and polite steering (`steer`).
- Three agent profiles, `raw`, `text` and `markdown`, selected with `--profile`. The default is `text` for HTML and `raw` for Markdown and plain text.
- `--html <file>`: a self-contained two-pane report with no scripts or external assets.
- `--json` and `--sarif` output, and `--fail-on warn|high` for CI.
- `undertext clean <target>`: prints only the human-visible text with invisible Unicode removed.
- Library API: `scan` and `clean`, with type declarations. Both remove control characters, reject empty content with an `input` error and note content that does not look like text, as the command line does.
- `undertext demo [name]`: offline demos on bundled fixtures (`gitlab`, `unicode`, `benign`). The `gitlab` fixture is a reconstruction for demonstration, based on the public report at https://blog.dera.page/posts/gitlab-pushes-a-prompt-injection-to-every-instance/ ; it is not a copy of any GitLab page.
- A labelled corpus of 90 attack, steering and benign fixtures, with thresholds enforced by the test suite and results written to `bench/RESULTS.md`.
- A field test on 31 public pages, with every page's numbers and the method, in `docs/field-test.md`.
- Installation from GitHub with no build step: `npx github:dtoyoda10/undertext`. The parsers are bundled into the committed `dist/`, with their licence notices in `dist/THIRD_PARTY_LICENSES.txt`.

[0.1.0]: https://github.com/dtoyoda10/undertext/releases/tag/v0.1.0
