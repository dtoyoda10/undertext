# Security policy

## Supported versions

Security fixes are made on the latest release.

## What counts as a vulnerability

undertext reads untrusted pages, so these are security bugs in undertext and should be reported privately:

- **Terminal injection:** text from a page reaching the terminal with control characters or escape sequences intact.
- **Report injection:** anything from a page that ends up in the HTML report as markup rather than text, or a report that loads a script, image, stylesheet or any other external resource.
- **Unexpected network access:** a request made for a file or stdin target, by `undertext demo`, with `--no-fetch-css`, or by the library when no fetcher was passed; a request to a scheme other than `http` or `https`; a redirect followed to another scheme.
- **Cap bypass:** a response that makes undertext exceed its timeout, size or redirect limits.
- **Code execution or file access:** any input that makes undertext execute code, or read or write a file other than the target and the `--html` output.
- **Denial of service:** a small input that makes undertext hang or exhaust memory.

These are not vulnerabilities, and belong in a normal issue:

- **Hidden text that undertext missed, or routine text it flagged.** undertext is an inspection aid with [documented limits](docs/limits.md), not a security boundary. Use the "Wrong result" issue form.
- **Hidden text you found on someone else's website.** Report that to the site's owner.

## Reporting

Report privately through GitHub: https://github.com/dtoyoda10/undertext/security/advisories/new

Please include the undertext version (`undertext --version`), the smallest input that reproduces the problem, and what you observed. Do not open a public issue for a vulnerability.

You will get an acknowledgement, and the fix and advisory will credit you unless you ask otherwise.

## Using undertext safely

- undertext never executes scripts from a page, and fetching is limited to `http` and `https` with fixed caps on time, size and redirects.
- Scanning a URL sends a request to that server, and to the servers hosting its stylesheets unless you pass `--no-fetch-css`. Save the page and scan the file if you do not want that.
- The page chooses its stylesheet URLs, and undertext does not refuse ones that point at loopback, link-local or private addresses. When you scan a URL you do not trust from a machine that can reach internal services, pass `--no-fetch-css`.
- A clean result is not a guarantee. `undertext clean` removes text a person would not see; it does not judge the visible text, which can carry instructions of its own.
