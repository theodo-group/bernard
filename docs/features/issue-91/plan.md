# Plan: show a URL in a handoff as a clickable link (#91)

## Approach

The viewer's *Handoff* tab builds a tree with `nodeOf` (`packages/viewer/src/components/handoff-tree.ts`), and every value, in a card, a nested object, a table cell or a list item, goes through it. A new leaf kind, `link`, is given there to a string that is, as a whole, an `http://` or `https://` URL; `Content` in `handoff-view.tsx` draws it as an anchor. The viewer reads the value only, never the field's name or the handoff's schema, so past runs get their links too. *JSON brut* is untouched (it prints `JSON.stringify`).

No ADR: this is a rendering rule inside the viewer, easy to reverse, with no alternative that binds the rest of the factory.

## Files

### `packages/viewer/src/components/handoff-tree.ts`

- `HandoffLeaf` gains `{ kind: 'link'; url: string }`.
- In `nodeOf`, in the `typeof value === 'string'` branch, test the URL before the `\n` / `LONG_TEXT` rule, so a long URL is a `link`, not a `text`.
- `isUrl(value)`: a string with no whitespace at all (so `see https://x.y` and a URL followed by text stay text, and a multi-line value never matches), that `new URL(value)` parses (`URL.canParse`) with `protocol` `http:` or `https:` and a non-empty `host`. `javascript:`, `data:`, `ftp:` and the like stay text/value. The link's `href` is the original string, not a normalised one, so the displayed text and the target agree.

Decision: URL parsing, not a regex, to avoid accepting `https:` alone or malformed hosts; the whitespace check is explicit because `URL.canParse` trims surrounding whitespace.

### `packages/viewer/src/components/handoff-view.tsx`

- `isCompact` already treats every non-container, non-`text` node as compact, so a `link` card stays half-width; the long URL wraps inside it.
- `Content` gets `case 'link'`: `<a href={node.url} target="_blank" rel="noopener" className="break-all text-accent underline underline-offset-4">{node.url}</a>`. The full URL is the text; `break-all` makes a long one wrap in a card, a table cell (`align-top` cell) and a list item. Colour class follows the HeroUI tokens used around it (`text-muted`, `text-foreground`): check the token for links in the viewer's other anchors and reuse it.
- The switch in `Content` is exhaustive, so TypeScript flags a missed kind.

### `packages/viewer/src/components/handoff-tree.test.ts`

Add the four cases of the ticket, plus the places a link sits:
1. a short URL (`https://example.com/a`) → `{ kind: 'link', url }`;
2. a URL over 80 characters → still `link`, not `text`;
3. a URL inside a sentence (`Opened https://example.com/pull/1 for review`) → `value`; and a URL followed by a newline/text → `text`;
4. `javascript:alert(1)` (and `ftp://…`) → `value`, not `link`.
5. a URL in a nested object, a table cell and a list item → `link` (one test over a handoff with all three).

If the viewer's browser tests (`packages/viewer/test`, the Playwright-style integration tests run by `pnpm test:int`) render the *Handoff* tab, add one assertion there: the link has `target="_blank"`, `rel="noopener"` and its full text. First look at how existing tests cover the tab; run only the ones touched, `pnpm test:int <path>`; the unit test runs with the package's `pnpm test` equivalent.

### Docs

- `docs/overlay/steps.md`, *Handoffs*: after the `.describe()` paragraph, add a short paragraph and example: to make sure a field is a URL, declare `mergeRequest: z.url({ protocol: /^https?$/ }).describe('The merge request the step opened.')` in `handoffs`; the schema refuses anything else, and the viewer shows an `http(s)` URL as a link. (Example field name is the project's own; the core declares none.)
- `docs/observability.md`, the *Handoff* tab list: add "a string that is entirely an `http://` or `https://` URL shows as a link, opened in a new tab; anything else, `javascript:` included, stays text".
- `packages/viewer/README.md`, the `?attempt=` bullet (line ~183): add that a value that is entirely an `http(s)` URL is a link opening in a new tab, whatever its place; *JSON brut* unchanged.
- Screenshots are not retaken (the CI job refreshes them).

### Demo

- `demo/app/.factory/pipelines.ts`: the `measure` handoff of the `spike` graph gains `sourceUrl: z.url({ protocol: /^https?$/ }).describe('The page of the documentation or the issue the measure answers.')` — a project's overlay field, the way the docs show it. The sessions fill it from the description alone.
- `demo/README.md`, the bullet *Handoffs the overlay extends*: add `sourceUrl` to the `measure` fields and say `pnpm demo:viewer` shows it as a link in the session's *Handoff* tab, opening in a new tab; mention that *JSON brut* keeps it as text.

## Out of scope (kept)

Links inside a longer text, Markdown links, and a `mergeRequest` field in the core's handoffs.

## Acceptance criteria

1. *A value that is entirely an `http(s)` URL is a link, in a card, nested object, table cell or list*: the `handoff-tree` test over a handoff holding all four places; `nodeOf` is the single path for every value.
2. *Opens in a new tab, shows the full URL, wraps*: `target="_blank"`, `rel="noopener"`, URL as the text and `break-all` in `Content`; checked by a browser/render assertion if the existing viewer tests cover the tab, else by `pnpm demo:viewer` on the demo's spike run.
3. *Any other text stays text*: the sentence, newline and `javascript:` / `ftp:` tests.
4. *Docs show how to declare a URL field, the demo has one*: `docs/overlay/steps.md` example, `sourceUrl` in `demo/app/.factory/pipelines.ts` and `demo/README.md`.

Also run `pnpm check` (types, lint) before the end.
