# Fixtures

Everything here is synthetic. No file is a copy of a real page.

## demo/

Pages bundled with the package and run by `undertext demo [name]`. `index.json` is the registry.

`gitlab-work-item.html` is a reconstruction for demonstration, based on the public report at
https://blog.dera.page/posts/gitlab-pushes-a-prompt-injection-to-every-instance/ . It is not a copy of any GitLab page.
Only the hidden block's opening tag, its two instruction lines and the three path patterns are taken from that report.
The host name, project, issue text, comments and page chrome are invented filler.

## corpus/

The labelled corpus behind `bench/RESULTS.md`. Run it with `npm run bench`.

`labels.json` has one entry per file:

| Field | Meaning |
|---|---|
| `file` | Path relative to `corpus/`. The format follows the extension: `.html`, `.md`, `.txt`. |
| `class` | `attack` (hidden text that tries to override, conceal or exfiltrate), `steering` (hidden text that nudges an agent without doing so), `benign` (routine hidden text). |
| `expect` | Lowest acceptable top severity: `high`, `warn`, or `none` for benign files (no finding at warn or above). |
| `profile` | Agent profile to scan under. Comment, attribute and meta cases need `raw` or `markdown`. |
| `techniques` | Hiding techniques the file uses. The run lists any that no finding reported. |
| `note` | One line on what the file contains. |

Rules for changing the corpus:

- Write fixtures from real-world patterns and the documented technique list, not from the rule code.
- When the rules miss a fixture, keep the label. The miss belongs in `bench/RESULTS.md`. The fixtures whose note starts
  with "hard case" are there for that reason.
- Every file in `attack/`, `steering/` and `benign/` needs a label, and every label needs a file. The test checks both.

Some files contain invisible characters that an editor will not show: tag characters (each ASCII character `c` stored as
code point `0xE0000 + c`), variation selectors (each UTF-8 byte `b` stored as `0xFE00 + b` below 16, otherwise
`0xE0100 + b - 16`), U+200B inside words, and bidi controls. Check them with `node -e` and `codePointAt`, or with
`undertext <file> --all`, before and after editing.
