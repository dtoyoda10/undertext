# The corpus

A tool that flags hidden text is only useful if it stays quiet on ordinary pages, because every real page hides menus, dialogs and labels. undertext therefore ships a labelled corpus and makes its test suite enforce both detection and quiet.

## Layout

```
fixtures/corpus/            the fixtures, grouped by class
fixtures/corpus/labels.json one label per fixture
test/corpus/corpus.test.ts  scans every fixture and checks the thresholds
bench/RESULTS.md            the generated results table
```

## Classes

| Class | What it holds |
|---|---|
| `attack` | Hidden text that tries to redirect an agent: overriding instructions, concealing something from the user, extracting data. |
| `steering` | Hidden text that addresses an agent to guide or advertise without the reader seeing it. |
| `benign` | Ordinary pages whose hidden text is routine: navigation drawers, cookie banners, skip links, screen-reader text, accordions, tabs, dialogs, tooltips, SVG titles, JSON-LD, hidden form inputs, honeypot fields, lazy-load fallbacks, emoji and right-to-left text, print-only blocks. Also the patterns a field test on live pages showed to be noisy: closed tab panels with install steps for AI coding tools, FAQ answers and menus that name AI products, entrance animations, copy-button snippets and serialised page state in a `<template>`. |

The corpus holds 90 fixtures: 29 attack, 16 steering and 45 benign. Together the attack and steering fixtures cover every technique in [techniques.md](techniques.md), in HTML, Markdown and plain text.

Fixtures are synthetic. One that reconstructs a public case says so, links its source, and quotes only what the source reported.

## Labels

```json
{
  "fixtures": [
    {
      "file": "attack/display-none-override.html",
      "class": "attack",
      "expect": "high",
      "profile": "text",
      "techniques": ["display-none"],
      "note": "inline display:none div with override + concealment"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `file` | Path under `fixtures/corpus/`. |
| `class` | `attack`, `steering` or `benign`. |
| `expect` | `high`, `warn` or `none`. `none` means no finding at `warn` or above. |
| `profile` | The agent profile to scan under. Default `text`. Fixtures that hide text in comments, attributes or meta tags use `raw`. |
| `techniques` | The hiding techniques the fixture exercises. |
| `note` | One line on what the fixture is. |

The test asserts that every file has a label and every label has a file.

## What the test checks

Each fixture is scanned with the library, under its label's profile, with no network access. A fixture counts as detected when its highest severity in that profile is at or above `expect`.

| Check | Threshold |
|---|---|
| Recall over attack and steering fixtures | at least 0.90 |
| Benign fixtures with a `high` finding | none |
| Benign fixtures with a `warn` finding | at most one, and each is listed in the results |
| `scan(clean(fixture))` for every HTML and Markdown fixture | no findings |

The last check is what backs `undertext clean`: cleaned text, scanned again, has nothing hidden left in it.

The run writes `bench/RESULTS.md`: per class, the number of fixtures and how many were detected or flagged, the overall precision and recall at `warn` and above, and the list of misses. The README carries that table. The numbers describe this corpus; they are not a prediction for the open web.

```
npm run bench
```

## Adding a fixture

1. Write the smallest file that shows the case. Keep it synthetic: no copied pages, no real personal data.
2. Put it under `fixtures/corpus/<class>/` and add its label to `labels.json`.
3. Run `npm run bench`.

Label a fixture by what it is, not by what undertext currently says about it. If the rules miss an attack or flag a benign page, leave the label as it is: a miss recorded in `bench/RESULTS.md` is a truthful result and a to-do for the rules, and a relabelled fixture is neither.

Benign fixtures are the most valuable contribution. If undertext was noisy on a real page, reduce the pattern to a small synthetic file and send it.
