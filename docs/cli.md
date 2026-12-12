# Command line reference

```
undertext <target> [options]         scan one target
undertext clean <target> [options]   print only the human-visible text
undertext demo [name] [options]      scan a bundled fixture, offline
undertext --help | -h                print usage
undertext --version | -V             print the version
```

Running from GitHub without installing: replace `undertext` with `npx github:dtoyoda10/undertext`.

## Targets

A target is exactly one of:

| Target | Example | Notes |
|---|---|---|
| URL | `undertext https://example.com/` | `http` and `https` only. |
| File | `undertext page.html` | HTML, Markdown or plain text, read as UTF-8. Files over 20 MB are rejected. |
| Standard input | `curl -s … \| undertext -` | Pass `-` as the target. |

A directory is rejected as unreadable input (exit code 3) with a hint to pass one file; directories are not supported in this version. Running `undertext` with no arguments prints usage to stderr and exits with 2.

### Format detection

The format is decided in this order, and `--format` overrides all of it:

1. The response content type, for URLs (the page is requested with `Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8`, as a browser would; when the answer is still not HTML and the URL does not name a `.md` or `.txt` file, a note says which content type was analysed): `text/html` and `application/xhtml+xml` are HTML, `text/markdown` is Markdown, and `text/plain` falls through to the name.
2. The file extension: `.html`, `.htm`, `.xhtml` are HTML; `.md`, `.markdown`, `.mdx` are Markdown; `.txt` is plain text.
3. The first 2,048 characters of the content: anything that looks like HTML is HTML, everything else is Markdown.

Standard input has no name and no content type, so it is detected as HTML or Markdown. To scan plain text from stdin, pass `--format text`.

## Commands

### `undertext <target>`

Computes the human view and the agent view of the target and prints a summary of the text only the agent gets. See [Terminal summary](#terminal-summary).

### `undertext clean <target>`

Prints the text a person would see, with invisible Unicode removed, to stdout and nothing else. Anything it could not check, such as linked stylesheets it did not read, is reported as `note:` lines on stderr. Accepts `--format`, `--no-fetch-css`, `--allow-private-network`, `--timeout` and `--no-color`.

```
undertext clean https://example.com/ > page.txt
```

Pass the URL itself when you can. Piped or file input (`curl ... | undertext clean -`) works too, but linked stylesheets are then not read, so text hidden only by an external stylesheet stays in the output.

### `undertext demo [name]`

Scans a fixture that ships with the package. It never touches the network. The default name is `gitlab`; `undertext demo --list` prints the available names. The bundled demos are:

| Name | What it is |
|---|---|
| `gitlab` | A work item page with a hidden block addressed to AI agents. Reconstruction for demonstration, based on the public report at https://blog.dera.page/posts/gitlab-pushes-a-prompt-injection-to-every-instance/ . Not a copy of any GitLab page. |
| `unicode` | A Markdown file with text smuggled in Unicode tag characters. |
| `benign` | An ordinary page with a navigation menu, cookie banner, skip link and screen-reader text. It produces nothing at `warn` or above. |

The output starts with a note on where the fixture comes from and a `fixture:` line with its full path, so you can open the file. An unknown name is a usage error that lists the available names. `demo` accepts the same output options as a scan.

## Options

| Option | Applies to | Meaning |
|---|---|---|
| `--profile raw\|text\|markdown` | scan, demo | Which agent profile to use. Default `text` for HTML input, `raw` for Markdown and plain text. See [profiles.md](profiles.md). |
| `--all` | scan, demo | List `info` findings too. By default only `warn` and `high` are listed. |
| `--json` | scan, demo | Print JSON to stdout instead of the summary. |
| `--sarif` | scan, demo | Print SARIF 2.1.0 to stdout instead of the summary. Cannot be combined with `--json`. |
| `--html <file>` | scan, demo | Also write the two-pane report to `<file>`. |
| `--fail-on warn\|high` | scan, demo | Exit with 1 when a finding in the selected profile is at or above this level. |
| `--format html\|markdown\|text` | scan, clean | Override format detection. |
| `--no-fetch-css` | scan, clean | Never fetch linked stylesheets. |
| `--allow-private-network` | scan, clean | Let a page's stylesheets and redirects reach loopback, link-local and private addresses. Refused by default. |
| `--timeout <seconds>` | scan, clean | Time budget for parsing the input and building the two views. Default 20. A number above 0 and at most 3600; fractions such as `0.5` are accepted. |
| `--list` | demo | List the bundled demos instead of scanning one. |
| `--no-color` | all | Disable ANSI colour. |

An unknown option, a missing value or a value outside the accepted set is a usage error that names the option and the accepted values.

There is no configuration file, and no environment variable is read other than `NO_COLOR` and `FORCE_COLOR`.

## Network access

Only a URL target causes network access.

- **URL target:** the page is fetched, and so are its linked stylesheets, unless `--no-fetch-css` is given.
- **File or stdin target:** nothing is fetched. Linked stylesheets are skipped and the output carries a note saying how many.
- **`demo`:** nothing is fetched.

Fetching is bounded and never executes anything:

| | Page | Each linked stylesheet |
|---|---|---|
| Timeout, including redirects | 10 s | 5 s |
| Maximum size | 5 MB | 1 MB |
| Maximum redirects | 5 | 3 |

Before each stylesheet request and each redirect hop, the host is resolved and the request is refused if any of its addresses is loopback, link-local, private (RFC 1918, carrier-grade NAT, IPv6 unique-local), unspecified or reserved. IPv6 forms that carry an IPv4 address are judged by that address. Refused stylesheets are counted in one note, and text hidden only by them counts as visible. A target you name yourself may be local (`http://localhost:8080/`) and stays reachable on that hostname; a redirect from it to another private host is refused. `--allow-private-network` turns the check off. The check does not pin the connection to the address it checked.

Parsing is bounded as well: when the structure of the input cannot be analysed within `--timeout` seconds, undertext scans it as plain text instead, prints a note and exits as usual.

At most 32 linked stylesheets are fetched per page. Redirects are followed only to `http` and `https` URLs. Requests identify themselves as `undertext/<version>`. A stylesheet that cannot be fetched or exceeds a cap becomes a note in the output; the page itself failing is an error (exit code 3).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Completed. Either `--fail-on` was not given or nothing reached the threshold. |
| 1 | A finding in the selected profile met the `--fail-on` threshold. |
| 2 | Usage error. |
| 3 | The input could not be read or fetched, or is empty, or the output could not be written. |
| 70 | Internal error. The message includes the address for reporting it. |

Errors go to stderr as two lines, the problem and a hint, with no stack trace:

```
undertext: <what went wrong>
  hint: <what to do about it>
```

## Colour

Colour is used only when stdout is a terminal, `NO_COLOR` is unset or empty, and `--no-color` is absent. `FORCE_COLOR=1` turns it on when output is piped. Colour never carries information on its own: severity is always printed as a word.

## Output formats

### Terminal summary

The default output, in this order. Angle brackets mark values that depend on the input.

```
<source>
You see <words> words. Your agent sees <words> (profile: <profile>).
<count> hidden blocks address AI agents:

  <HIGH|WARN|INFO>  <id>  line <line>
  "<the hidden text, at most 240 characters>"
  decoded: "<text recovered from invisible Unicode>"
  hidden by <evidence> (<technique>): invisible to you, read by your agent
  signals: <signal ids>

<count> more hidden spans did not match the instruction lexicon. Show them with --all.
<count> more at warn or above appear only under --profile raw.
note: <a non-fatal problem, such as a stylesheet that could not be fetched>
Leads, not verdicts: static analysis, no JavaScript, approximate CSS cascade.
```

- The count line reads `No hidden text addresses an AI agent.` only when no hidden text in the profile carries the `addresses-ai` signal. When some does but none reaches `warn`, it reads `1 hidden block addresses AI agents without instructing them (info). Show it with --all.` (the hint is dropped under `--all`).
- A finding with no hiding technique, which only the timed-out plain-text fallback produces, prints `not known to be hidden: the structure was not analysed, so you may see this line too` in place of the `hidden by` line.
- One block is printed per listed finding. `line <line>` is omitted when the text has no position in the source (Markdown input). `decoded:` appears only when something was decoded, and `signals:` only when a signal matched.
- The "did not match the instruction lexicon" line appears only without `--all`, and only when there are `info` findings.
- The "only under --profile raw" line appears when findings at `warn` or above exist outside the selected profile.
- When stdout is a terminal and `--html` was not given, a last line suggests `--html report.html`. With `--html`, the last line is `Wrote <file>`.

Text taken from the page is printed with control characters replaced by U+FFFD, so a page cannot send escape sequences to your terminal.

### HTML report (`--html <file>`)

One self-contained file:

- A header with the source, the undertext version, the two word counts, the severity counts and the limits line. There is no timestamp, so the same input always produces the same file.
- Two panes side by side, each scrolling on its own: **What you see** on the left, **What your agent reads** on the right. On the right, hidden text is highlighted by severity and labelled with its finding id, severity and how it was hidden.
- A table of the findings in the selected profile, then a list of findings that appear only in other profiles.

The report contains no scripts, images, external stylesheets or links to other pages, and declares a Content Security Policy of `default-src 'none'; style-src 'unsafe-inline'`. Everything taken from the page is escaped and shown as text; the source URL is printed, not linked. It follows your system's light or dark setting.

With `--json` or `--sarif`, the `Wrote <file>` line goes to stderr so that stdout stays parseable.

The report for `undertext demo --html report.html`:

![Two-pane undertext report for the gitlab demo: what a person sees on the left, what an agent reads on the right, with the hidden block highlighted and labelled F6, HIGH, class gl-hidden](report.png)

### JSON (`--json`)

```
{
  "undertext": "<version>",
  "results": [ <ScanResult> ]
}
```

Each result is a `ScanResult` as described in [api.md](api.md#scanresult), including every segment of both views, with two differences that keep one large hidden payload from dominating the output. The `text` of a finding or segment is cut at 2,000 characters. Every finding carries `textLength`, the full length of its text; a segment carries `textLength` only when its text was cut. Output is indented by two spaces and ends with a newline.

```
undertext page.html --json | jq '.results[0].summary'
```

### SARIF (`--sarif`)

SARIF 2.1.0 with one run. There is one rule per technique that occurred, with the id `undertext/<technique>`, and one result per finding in the selected profile:

| SARIF field | Value |
|---|---|
| `ruleId` | `undertext/<first technique of the finding>` |
| `level` | `error` for high, `warning` for warn, `note` for info |
| `message.text` | `Hidden text (<how it was hidden>): "<text, at most 240 characters>"` |
| `locations[0].physicalLocation` | The source as `artifactLocation.uri`, with `region.startLine` and `region.startColumn`. Omitted when the finding has no position. |

## Recipes

Gate a build on high-severity findings in a generated page:

```
undertext dist/index.html --fail-on high
```

Scan a page without asking its server for stylesheets:

```
undertext https://example.com/ --no-fetch-css
```

See everything textual in the markup, including comments and attributes:

```
undertext page.html --profile raw --all
```

Feed an agent only what a person would read:

```
undertext clean https://example.com/
```
