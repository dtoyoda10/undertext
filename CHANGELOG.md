# Changelog

All notable changes to undertext are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-12

First release.

### Added

- `undertext <target>`: scans a URL, a file or stdin and reports the text a page hides from a person and hands to an agent, quoted and labelled by how it was hidden.
- Static visibility model: the `hidden` attribute, `display: none`, `visibility: hidden`, zero opacity, zero font size, off-screen positioning, negative text indent, clipping, zero size with hidden overflow, text the same colour as its background, well-known utility classes, `<template>`, `<noscript>`, comments, attributes and meta tags, with hiding inherited down the tree.
- Style resolution without a browser: inline styles, `<style>` elements and linked stylesheets, with selector matching, specificity, source order and `!important`. Linked stylesheets are fetched only for URL targets, within fixed caps; `--no-fetch-css` turns that off.
- Invisible Unicode detection in HTML, Markdown and plain text: zero-width characters, bidi overrides and isolates, and text smuggled in tag characters or variation selectors, decoded back to readable text.
- Deterministic scoring of hidden text against a fixed lexicon, giving `info`, `warn` or `high`. The default output lists `warn` and above; `--all` lists everything.
- Three agent profiles, `raw`, `text` and `markdown`, selected with `--profile`. The default is `text` for HTML and `raw` for Markdown and plain text.
- `--html <file>`: a self-contained two-pane report with no scripts or external assets.
- `--json` and `--sarif` output, and `--fail-on warn|high` for CI.
- `undertext clean <target>`: prints only the human-visible text with invisible Unicode removed.
- Library API: `scan` and `clean`, with type declarations.
- `undertext demo [name]`: offline demos on bundled fixtures (`gitlab`, `unicode`, `benign`). The `gitlab` fixture is a reconstruction for demonstration, based on the public report at https://blog.dera.page/posts/gitlab-pushes-a-prompt-injection-to-every-instance/ ; it is not a copy of any GitLab page.
- A labelled corpus of attack, steering and benign fixtures, with thresholds enforced by the test suite and results written to `bench/RESULTS.md`.
- Installation from GitHub with no build step: `npx github:dtoyoda10/undertext`. The parsers are bundled into the committed `dist/`, with their licence notices in `dist/THIRD_PARTY_LICENSES.txt`.

[0.1.0]: https://github.com/dtoyoda10/undertext/releases/tag/v0.1.0
