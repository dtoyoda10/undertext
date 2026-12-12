# Contributing to undertext

Thanks for helping. The most useful contributions, in order:

1. **A page where undertext is wrong**, reduced to a small file: hidden text it missed, or routine text it flagged.
2. **A fix for one of those**, with the fixture that proves it.
3. **Documentation fixes.**

New features are welcome too, but open an issue first. undertext stays small on purpose: no browser, no LLM, no runtime dependencies, no configuration file.

## Reporting a wrong result

Open an issue with the "Wrong result" form and attach or paste the smallest input that reproduces it, plus the output of:

```
undertext <your file> --all --profile raw
```

Please do not paste private pages. Reduce the pattern to a synthetic file first. If the problem is a vulnerability in undertext itself, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Setting up

You need Node.js 24 for development. (The published tool runs on Node.js 20 and later; the test runner needs a newer version.)

```
git clone https://github.com/dtoyoda10/undertext.git
cd undertext
npm ci
```

| Command | What it does |
|---|---|
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm test` | The whole test suite, including the corpus |
| `npm run bench` | Only the corpus test, which regenerates `bench/RESULTS.md` |
| `npm run bundle` | Bundles `src/` into `dist/` |
| `npm run check:dist` | Fails when `dist/` does not match a fresh build |
| `npm run check:pack` | Packs the package, installs the tarball offline into an empty project and runs it |

All of them must pass before a pull request is merged; CI runs the same commands.

To try a change from the command line, rebuild and run the bundled CLI:

```
npm run bundle
node dist/cli.js demo
```

## The committed `dist/`

`dist/` is committed so that `npx github:dtoyoda10/undertext` works with no build step on the user's machine. That is also why the package has no `dependencies`, no `prepare` or `postinstall` script, and a bundling script called `bundle` instead of `build`: npm installs the development dependencies of a git dependency whenever its manifest has a script with one of those names. Everything the tool needs at run time is bundled.

When you change anything under `src/`, run `npm run bundle` and commit the updated `dist/` in the same pull request. `npm run check:dist` fails otherwise.

Parsers and other libraries are `devDependencies`, pinned to exact versions, and bundled. Adding one needs a good reason and a note in the pull request.

## Where things live

```
src/input/       resolving a URL, file or stdin; format detection; the capped fetcher
src/parse/       HTML, Markdown and plain text into one tree
src/css/         collecting stylesheets and resolving the tracked properties
src/visibility/  deciding which elements are hidden, and why
src/unicode/     invisible-character detection and decoding
src/score/       the scoring lexicon
src/views/       the human view and the agent views as text segments
src/report/      terminal, HTML, JSON and SARIF output
src/api.ts       scan and clean: the one place the pipeline is wired together
src/cli.ts       argument parsing and exit codes
fixtures/demo/   the bundled demos
fixtures/corpus/ the labelled corpus
test/            one directory per source directory
docs/            reference pages
```

## Changing detection

Detection changes are judged against the corpus, not against one page.

- **Add a fixture with every change to the rules.** A new technique needs a fixture that it catches and a benign fixture that it leaves alone. See [docs/corpus.md](docs/corpus.md).
- **Never relabel a fixture to make a test pass.** If the rules miss a fixture, that is a result to report.
- **Quiet is a feature.** A change that raises a benign fixture to `warn` or `high` needs a very good reason.
- **Keep it deterministic.** No network in tests, no randomness without a fixed seed, no timestamps in output.
- **Update the catalogue.** [docs/techniques.md](docs/techniques.md) documents every technique, utility class, signal and weight; change it in the same pull request.

## Fixtures

Fixtures are synthetic. Do not copy a real page, and do not include real names, email addresses or other personal data. A fixture that reconstructs a public case must say so in the file, link the public source, and quote only what that source reported. Describe what the text is and how it is hidden; do not attribute intent to anyone.

## Code style

- TypeScript, strict, ES modules. ESLint and the compiler are the style guide.
- Comments explain why, where the code cannot. No commented-out code and no to-do comments: open an issue instead.
- Expected failures throw `UndertextError` with a hint that tells the user what to do. Malformed input is never an error.
- Text taken from a page is untrusted. Escape it on the way into the HTML report and strip control characters on the way to the terminal. The report must stay free of scripts and external references.

## Pull requests

- One change per pull request, with tests.
- Say what you ran. If something does not pass, say that too.
- Add a line to `CHANGELOG.md` under an `Unreleased` heading for anything a user would notice.

By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE), and to follow the [code of conduct](CODE_OF_CONDUCT.md).
