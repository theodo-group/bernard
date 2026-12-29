# Documentation site

The factory's README, guides, vocabulary, IDRs and ADRs, rendered as a website with [VitePress](https://vitepress.dev). The package ships it, and `bernard view` serves it under `/docs/`, next to the run viewer: each links to the other from its header ([IDR](../../docs/idr/packaging-and-process.md#the-documentation)).

```sh
pnpm dev          # the viewer and this site, live, on http://localhost:4321: the viewer proxies /docs to VitePress
pnpm dev:docs     # VitePress, live, on http://localhost:5173/docs/
pnpm docs:diagrams  # draws docs/assets/*-light.svg and *-dark.svg from packages/docs/diagrams/sources/*.ts
pnpm docs:screenshots  # builds the viewer, shoots the screenshots of docs/assets/screenshots/ from fixtures/viewer-run/
pnpm check docs   # docs/pipeline.md and the diagrams are up to date, and the README and the guides read in a skim
pnpm check site   # the site builds into dist/docs/ with no dead link, its home page checked by diagrams/check-site.ts
pnpm build        # the CLI, the viewer, then this site into dist/docs/
```

The pages are the markdown files of the repo, written for GitHub and read there as they are: this package holds the site's configuration and theme, not a copy of the pages.

## What makes a page

`SECTIONS` in [.vitepress/config.ts](.vitepress/config.ts) is the sidebar, the nav and the list of pages. Every ADR of `docs/adr/` is a page, numbered in the sidebar under its `# heading`, and so is every IDR of `docs/idr/`, in the section _Implementation_; every other page is listed there, in reading order. `NOT_PAGES` lists the markdown that is never a page: the fixtures, the demo's app, a feature's records and `tmp/`.

- **A new ADR or IDR** needs nothing more.
- **Any other new markdown file** goes in a section of `SECTIONS`, or in `NOT_PAGES`: the build fails on a file in neither.

**A guide has at most 300 lines**, which `pnpm check docs` enforces. A longer one is split by topic: it stays as the entry page, the others go in the folder of its name, such as `docs/overlay/runner.md`, and in `SECTIONS` it becomes a group, `{ file, pages }`, which the sidebar nests.

A page's sidebar label is its first `# heading`, or the one `LABELS` gives it when headings would clash or not fit.

## Links

Write links as GitHub reads them, relative to the page. On the site:

- a link to a page stays on the site;
- a link to any other file or folder of the repo, such as `packages/cli/src/package.ts` or `core/scripts/`, opens it on GitHub, at the tag of the version the site documents;
- a link to nothing fails the build, whatever its extension. A link to `localhost` passes: the guides name the local Coder and the viewer.

An image in an HTML tag starts with `./`, such as `<img src="./docs/assets/bernard.svg">`: VitePress resolves the path as a module otherwise. `docs/assets/` is the site's public folder: the logo comes from there.

## Markdown

- **State diagrams**: the site bundles no Mermaid, and shows a `mermaid` fence as code. `pnpm docs:pipeline` draws each fence of the generated `docs/pipeline.md` into a pair of SVGs in `docs/assets/pipeline/`, in the Chromium of the viewer's Playwright (`pnpm --filter @bernard/viewer exec playwright install chromium`), and only when one is stale; `--redraw` forces it. Each SVG holds a hash of the source it was drawn from: `pnpm check docs` compares it, with no browser.
- **No Vue**: a `{{` stays text, in code as in prose. A page cannot use Vue's expressions or components.
- **Diagrams**: an SVG diagram is a TypeScript source in `packages/docs/diagrams/sources/<name>.ts`, drawn by [diagrams/draw.ts](diagrams/draw.ts) into `docs/assets/<name>-light.svg` and `<name>-dark.svg`. The drawer has no dependency and its output is byte-stable; `pnpm docs:diagrams` writes the files, and `pnpm check docs` fails on a stale one. Every SVG carries `role="img"`, a `<title>` and a `<desc>`; the drawer throws on a line wider than its box.
- **Light and dark**: a page references both files with GitHub's fragments, `![alt](assets/x-light.svg#gh-light-mode-only)` then `![alt](assets/x-dark.svg#gh-dark-mode-only)`. GitHub shows the one for the OS theme; on the site, [custom.css](.vitepress/theme/custom.css) hides the one that does not match the `.dark` class. Vite keeps the fragment at the end of the built `src`, which the selectors match; `pnpm check docs` fails when the built home page loses it.

## Home page and skim shape

- **The README is the home page**: the site rewrites it to `index.md`. It has no front matter and no Vue, so GitHub renders it as it is.
- **The README is the npm page too**: before `pnpm pack`, the Release workflow runs [npm-readme.ts](npm-readme.ts), which serves its images from the published package on jsDelivr, keeps the light image of each pair, and links its files on GitHub at the version's tag. npm shows the packed README and resolves its relative images and links outside the repo. An image outside `docs/assets/` fails it.
- **"Where to start"**: its table has a row to set up, write an overlay, run a feature and contribute, each a link and the command to copy. `pnpm check docs` fails when a row is missing or a link does not resolve; `test/home.test.ts` renders the README with the site's markdown and checks the table there.
- **The shape of a guide**, for a reader who skims and sets Bernard up for the first time:
  - an _I want to…_ list that links each goal to its section;
  - in a section, the smallest config to paste, then **Check it worked**, then the table of its fields;
  - edge cases and reasons last, folded in a `<details>`, with a blank line after its `<summary>` so GitHub renders the markdown in it. A warning is never folded.
- **Its limits**, which `pnpm check docs` enforces: an opening of 3 sentences, paragraphs of 3 lines of 100 characters, table cells of 160 characters, a link counted by its text.
- **Scope of the skim check**: `SCOPE` in [diagrams/check-guides.ts](diagrams/check-guides.ts) lists the README and the pages of the Guides section, those of `docs/overlay/` and `docs/recipes/` by their folder.

## Search

[.vitepress/search.ts](.vitepress/search.ts) keeps the search index small, as the browser downloads it whole:

- **An ADR** is found by its number and its title, not by its text. Every other page is searched in full.
- **Common words**, such as _the_ or _with_, are left out of the index and of what the reader types.

The build warns about a chunk over 500 kB (`chunkSizeWarningLimit`): find what grew before raising it.

## Glossary tooltips

[.vitepress/glossary.ts](.vitepress/glossary.ts) links the first use of each term of `docs/glossary/` in a section to its entry, and shows the first sentence of its definition on hover and on focus. The markdown holds nothing of it: on GitHub, the word is plain text.

- **A new term** gets its tooltip from its `**Term**:` entry. Write a first sentence that stands alone: past 200 characters, it is cut.
- **A term that is also an everyday word**, such as _left_ or _answer_, goes in `EVERYDAY_WORDS`, and gets none.

## Screenshots

- **What**: seven PNGs in `docs/assets/screenshots/`, the viewer's home page, a feature's page, a session's drawer on its log and on its handoff, the run select open, an earlier run picked and the project page, shot by `packages/viewer/screenshots/shoot.ts` on the recorded run of `fixtures/viewer-run/` ([packages/viewer/README.md](../viewer/README.md)).
- **In a page**: a plain markdown image, `![alt](assets/screenshots/home.png)`, with alt text.
- **CI** (`.github/workflows/screenshots.yml`, on a change to the viewer, the fixture, the lock file or the workflow):
  - on a pull request, the `check` job runs the script and fails on an error, never on a pixel difference;
  - on a push to `main`, the `update` job regenerates the PNGs and commits `docs/assets/screenshots/` with `[skip ci]` when one changed. Nothing is pushed to a pull request's branch.
  - both jobs run in the `mcr.microsoft.com/playwright` image, which ships Chromium and its fonts, so no job installs them from the runner's apt mirror. Its tag is the Playwright version of `pnpm-lock.yaml`: bump both together, `screenshots.int.test.ts` fails otherwise.
- **What to allow on `main`**: the `update` job pushes with the `GITHUB_TOKEN` and `contents: write`. A branch protection that refuses the bot's push makes the job fail: allow `github-actions[bot]` to bypass it, or accept the failure and commit the PNGs by hand.
- **Size**: oxipng compresses the PNGs; the pull request that added the README home records the total of `dist/docs/` assets.
