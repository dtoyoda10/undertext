## What this changes

<!-- One or two sentences. Link the issue it closes, if any. -->

## Why

<!-- The page, pipeline or bug that motivated it. -->

## What you ran

<!-- Tick only what you ran and saw pass. If something fails, say so here. -->

- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run bundle` and committed the updated `dist/` (needed for any change under `src/`)
- [ ] `npm run check:dist`

## If this changes detection

- [ ] Added a fixture that the change catches, and a benign fixture it leaves alone
- [ ] Did not relabel an existing fixture to make a test pass
- [ ] Updated `docs/techniques.md` (techniques, utility classes, signals, weights)
- [ ] `bench/RESULTS.md` is regenerated and any new miss or benign `warn` is explained below

## Checklist

- [ ] Fixtures are synthetic: no copied pages, no personal data; a reconstruction of a public case is labelled and linked
- [ ] No new runtime dependency
- [ ] `CHANGELOG.md` updated for anything a user would notice
