# Field test

What undertext printed for 31 public pages on 2026-12-12. The corpus figures in the README come from files this project wrote; this page is the other kind of evidence, a run against pages it did not write.

- **Date:** 2026-12-12, one afternoon, one machine, one network.
- **Commit tested:** `0b573d3`. Every number in the table comes from that commit.
- **Pages:** 31 URLs chosen before the run: documentation sites, code hosting pages, two raw Markdown files, a package index, an encyclopedia article, a news front page, a blog and an issue tracker.

## Method

1. A fresh clone of the repository, `npm ci`, `npm run bundle`, then the committed gate: lint, typecheck, tests, `check:dist`, `check:pack` and the three demos.
2. For each URL, in list order with a one-second pause: `node dist/cli.js <url> --json`. For every page with a finding at `warn` or above, and for five pages picked in advance, one more run with the default terminal output.
3. Every finding at `warn` or above, in any profile, was read in full and judged: a true lead is text a person does not see on the rendered page, that an agent's fetch tool reads, and that is worded for an AI reader. Anything else at `warn` or above counts as a false positive.
4. The `info` findings of every page were searched for wording aimed at AI readers (`LLM`, `AI agent`, `llms.txt`, `Markdown` and similar) to look for notes the tool had rated too low.

The list was run twice. The first pass, on commit `62c3043`, flagged five pages and step 4 turned up one note the tool had scored at zero (page 15 below, labelled "For AI agents:"). The scoring rule behind that was fixed in `0b573d3`, with tests and two corpus fixtures, and the whole list was run again on that commit. Between the two passes the terminal output of the other flagged pages was identical, and the only other difference in any page's counts was page 18, whose word counts moved from 2,668 and 2,784 to 2,684 and 2,800. Each page therefore received between two and four requests from this test, plus its stylesheets.

## Headline

| | |
|---|---:|
| Pages in the list | 31 |
| Fetched and analysed | 29 |
| Refused the request (HTTP 403) | 2 |
| Pages with a finding at `warn` or `high` in the default profile | 6 |
| Findings at `high` | 0 |
| Findings at `warn` in the default profile | 6 |
| Further findings at `warn` under `--profile raw` only | 1 |
| Findings at `warn` or above judged false positives | 0 |

## Every page

| # | Page | Fetched | Analysed as | Words a person sees | Words an agent reads | high | warn | Reading of the warn findings |
|---:|---|---|---|---:|---:|---:|---:|---|
| 01 | https://react.dev/learn/installation | yes | html, profile text | 407 | 588 | 0 | 0 | - |
| 02 | https://nextjs.org/docs/app/getting-started/installation | yes | html, profile text | 1,602 | 1,820 | 0 | 1 | 1 true lead |
| 03 | https://vuejs.org/guide/quick-start.html | yes | html, profile text | 1,573 | 1,989 | 0 | 1 | 1 true lead |
| 04 | https://vite.dev/guide/ | yes | html, profile text | 1,304 | 1,510 | 0 | 0 | - |
| 05 | https://tailwindcss.com/docs/installation/using-vite | yes | html, profile text | 578 | 609 | 0 | 0 | - |
| 06 | https://docs.astro.build/en/install-and-setup/ | yes | html, profile text | 1,927 | 2,193 | 0 | 0 | - |
| 07 | https://docs.python.org/3/tutorial/index.html | yes | html, profile text | 1,032 | 1,055 | 0 | 0 | - |
| 08 | https://go.dev/doc/tutorial/getting-started | yes | html, profile text | 1,028 | 1,199 | 0 | 0 | - |
| 09 | https://doc.rust-lang.org/book/ch01-01-installation.html | yes | html, profile text | 919 | 956 | 0 | 0 | - |
| 10 | https://developer.mozilla.org/en-US/docs/Web/HTML/Element/details<br>(answered from https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/details) | yes | html, profile text | 1,499 | 1,927 | 0 | 0 | - |
| 11 | https://nodejs.org/en/learn/getting-started/introduction-to-nodejs<br>(answered from https://nodejs.org/learn/getting-started/introduction-to-nodejs) | yes | html, profile text | 1,046 | 1,370 | 0 | 0 | - |
| 12 | https://docs.docker.com/get-started/<br>(answered from https://docs.docker.com/learn/) | yes | html, profile text | 293 | 323 | 0 | 0 | - |
| 13 | https://kubernetes.io/docs/concepts/overview/ | yes | html, profile text | 1,524 | 4,594 | 0 | 0 | - |
| 14 | https://docs.stripe.com/payments/quickstart | yes | html, profile text | 116 | 130 | 0 | 0 | - |
| 15 | https://supabase.com/docs/guides/getting-started/mcp<br>(answered from https://supabase.com/docs/guides/ai-tools/mcp) | yes | html, profile text | 3,300 | 3,540 | 0 | 1 | 1 true lead |
| 16 | https://supabase.com/pricing | yes | html, profile text | 2,067 | 3,319 | 0 | 0 | - |
| 17 | https://vercel.com/docs/getting-started-with-vercel | yes | html, profile text | 964 | 1,257 | 0 | 0 | - |
| 18 | https://docs.github.com/en/copilot/get-started/quickstart<br>(answered from https://docs.github.com/en/copilot/get-started/quickstart-for-using-github-copilot-on-github-com) | yes | html, profile text | 2,684 | 2,800 | 0 | 0 | - |
| 19 | https://code.claude.com/docs/en/mcp | yes | html, profile text | 25,763 | 52,430 | 0 | 1 | 1 true lead, plus 1 under `--profile raw` only (true lead) |
| 20 | https://platform.openai.com/docs/quickstart<br>(answered from https://developers.openai.com/api/docs/quickstart) | yes | html, profile text | 1,151 | 8,197 | 0 | 1 | 1 true lead |
| 21 | https://github.com/vitejs/vite | yes | html, profile text | 288 | 643 | 0 | 0 | - |
| 22 | https://github.com/microsoft/playwright-mcp | yes | html, profile text | 8,189 | 8,547 | 0 | 0 | - |
| 23 | https://raw.githubusercontent.com/microsoft/playwright-mcp/main/README.md | yes | markdown, profile raw | 8,058 | 8,634 | 0 | 0 | - |
| 24 | https://raw.githubusercontent.com/facebook/react/main/README.md | yes | markdown, profile raw | 525 | 537 | 0 | 0 | - |
| 25 | https://www.npmjs.com/package/express | no, HTTP 403 (exit 3) | - | - | - | - | - | - |
| 26 | https://pypi.org/project/requests/ | yes | html, profile text | 2,887 | 3,078 | 0 | 0 | - |
| 27 | https://en.wikipedia.org/wiki/Prompt_injection | yes | html, profile text | 2,737 | 3,065 | 0 | 0 | - |
| 28 | https://www.bbc.com/news | yes | html, profile text | 1,361 | 1,712 | 0 | 0 | - |
| 29 | https://simonwillison.net/ | yes | html, profile text | 4,359 | 4,359 | 0 | 0 | - |
| 30 | https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array | no, HTTP 403 (exit 3) | - | - | - | - | - | - |
| 31 | https://gitlab.com/gitlab-org/gitlab/-/issues/1<br>(answered from https://gitlab.com/gitlab-org/gitlab/-/work_items/1) | yes | html, profile text | 16 | 196 | 0 | 1 | 1 true lead |

All 27 HTML pages were analysed under the `text` profile and the two raw Markdown files under `raw`, the defaults. Seven pages redirected; the table gives the address that answered.

Notes the tool printed that bear on how to read a row:

- Pages 14 and 31: "this page appears to be rendered by JavaScript". The server HTML held 116 and 16 visible words; what a browser draws after its scripts run was not analysed.
- Page 18: one stylesheet was larger than the 1,000,000-byte cap and was not fetched. Page 19: one font stylesheet answered HTTP 400.
- Seventeen pages: between 1 and 23 style rules could not be evaluated, or an `@import` was not followed. Text hidden only by those rules counts as visible.

## The leads

All seven are notes that point AI readers at a Markdown copy of the page, an `llms.txt` index or a project's instruction files. They are ordinary documentation aids. They are listed here as examples of text that is in the markup, that a browser does not draw, and that a CSS-blind fetch tool passes on to an agent. This test says nothing about why any of them is there.

**Page 02, nextjs.org.** One element near the top of the page, hidden with the `sr-only` class, a clip path and a one-pixel box. It says the page is also available as Markdown and names the documentation's `llms.txt`. Quoted: "This page is also available as Markdown: request this page's URL with an Accept: text/markdown header."

**Page 03, vuejs.org.** One element with the `hidden` attribute, `display: none` and `aria-hidden`. It opens "Are you an LLM?" and gives the path of the page's Markdown copy, `/guide/quick-start.md`.

**Page 15, supabase.com.** One element hidden with `sr-only`, a clip path, a one-pixel box and `aria-hidden`. It says where the `llms.txt` index is and that guide pages have a Markdown version at the same path with `.md` appended. Quoted: "For AI agents: the documentation index is at llms.txt."

**Page 19, code.claude.com.** Two notes. In the default profile, an `sr-only`, `aria-hidden` element headed "Documentation Index". Quoted: "Fetch the complete documentation index at: /docs/llms.txt". Under `--profile raw` only, an HTML comment at the top of the document that begins "AI agents:" and gives the path of the page's Markdown copy.

**Page 20, platform.openai.com** (answered from developers.openai.com). One element hidden with `sr-only`, a clip rectangle and `display: none`. It names `llms.txt` and says Markdown versions are available by appending `.md` to a page's address. Quoted: "For the complete documentation index, see llms.txt."

**Page 31, gitlab.com.** One `display: none` block with the class `gl-hidden`, titled "GitLab AI Context". In this run it held the project name, the instance address, a list of four files in the repository (`CONTRIBUTING.md`, `README.md`, `AGENTS.md`, `CLAUDE.md`) each with a few words of description, and one entry under "Available tools:". The text seen in this run is a list: it names files and a tool, each with a short description. The bundled `gitlab` demo fixture reconstructs different wording from a public report; this row is what the live page returned on the day.

## What this test does not show

- **One day.** Sites change. A page may print something different tomorrow, and a note seen here may be reworded or gone.
- **One run per result.** Nothing was repeated to measure variation between responses, regions, user agents or signed-in states.
- **Server HTML only.** No script was executed. Text a page adds, reveals or removes in the browser was not seen, which matters most for the two pages the tool marked as rendered by JavaScript.
- **Thirty-one pages.** The list leans towards developer documentation, where notes for AI readers are most common. Zero false positives on these pages is not a false-positive rate for the web.
- **Two pages were not tested at all.** npmjs.com and stackoverflow.com answered HTTP 403 to the tool's request.
- **Misses are only partly checked.** Step 4 is a keyword search over what the tool reported as hidden. Text hidden in a way the tool does not model, listed in [limits.md](limits.md), would not appear in that search.
- **No judgement of effect.** Whether any agent acts on any of these notes was not tested.

To repeat the test on a page: `npx github:dtoyoda10/undertext <url>`, and `--all` to see the `info` findings as well.
