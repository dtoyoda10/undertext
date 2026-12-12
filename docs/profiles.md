# Agent profiles

"What your agent reads" needs a definition. undertext's is: **text extracted from the markup without applying CSS**. A tool that fetches a page and converts it to text does not know which elements a stylesheet hides, so it keeps their text.

How much of the markup such a tool keeps varies, so undertext defines three profiles. Choose one with `--profile` on the command line or `profile` in the library; the default is `text` for HTML input and `raw` for Markdown and plain text.

| Profile | Models | Contains |
|---|---|---|
| `text` | Converting HTML to plain text | Every text node in the body, the page title, and `<title>`/`<desc>` inside SVG |
| `markdown` | Converting HTML to Markdown | Everything in `text`, plus image `alt` text and the `title` of links and images |
| `raw` | Reading the markup itself | Everything in `markdown`, plus comments, `title` on any element, `aria-label`, `aria-description`, `placeholder`, long `data-*` values and descriptive `<meta>` tags |

These are undertext's own definitions. They are not a model of any particular agent, product or conversion library, and undertext makes no claim about what a specific agent does with a page.

No profile contains the contents of `<script>` or `<style>`, or the values of hidden form inputs.

## Where each kind of text appears

| Source | `text` | `markdown` | `raw` |
|---|---|---|---|
| Text nodes, visible or hidden by CSS | yes | yes | yes |
| Text inside `<template>` or `<noscript>` | yes | yes | yes |
| `<title>` and `<desc>` inside `<svg>` | yes | yes | yes |
| `alt` on images | | yes | yes |
| `title` on links and images | | yes | yes |
| `title` on other elements | | | yes |
| `aria-label`, `aria-description`, `placeholder` | | | yes |
| `data-*` values of four or more words | | | yes |
| HTML and Markdown comments | | | yes |
| Descriptive `<meta>` tags | | | yes |

## What the profile changes

- **The agent word count.** `Your agent sees N` counts the words in the selected profile.
- **Which findings are listed and counted.** The summary, `--fail-on`, the SARIF output and the findings table in the HTML report cover the findings in the selected profile.
- **Nothing about the human view.** `You see N` and the output of `undertext clean` are the same under every profile.

A scan always computes all three. The JSON output and the library result hold every finding with the list of profiles that contain it, and the terminal summary tells you when findings at `warn` or above exist only under a wider profile.

## Choosing

- **`text`** is the default for HTML: text hidden by CSS is the case that a person cannot notice and a plain conversion cannot filter.
- **`markdown`** suits pipelines that convert pages to Markdown before handing them to a model.
- **`raw`** suits agents and tools that are given the source itself, and is the default for Markdown and plain text, which agents usually read as written, comments included. It is the noisiest profile, because comments and attributes on ordinary pages are full of routine text.

The word-count gap alone is not a signal. Every real page hides menus, dialogs and labels, so the agent view is almost always longer than the human one. What matters is what the extra text says.
