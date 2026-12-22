# Show a URL in a handoff as a clickable link

Graph: `viewer`
Depends on: none

## Goal

In the viewer's *Handoff* tab, a string that is, as a whole, an `http://` or `https://` URL shows as a link that opens in a new tab.

## Scope

- `packages/viewer/src/components/handoff-tree.ts`: `nodeOf` gives the kind `link` to such a string, checked before the rule that makes a string over 80 characters a `text`.
- `packages/viewer/src/components/handoff-view.tsx`: `Content` draws the `link` kind: `<a href target="_blank" rel="noopener">` showing the full URL, wrapping when long.
- `packages/viewer/test/**` (or wherever `handoff-tree.test.ts` lives): the tests.

## Acceptance criteria

1. `nodeOf("https://example.com/a")` is a `link` (short URL); `http://` too.
2. A URL over 80 characters is a `link`, not a `text`.
3. A URL inside a sentence (`see https://example.com now`) stays `text`.
4. `javascript:alert(1)` stays `text`; so do other schemes (`ftp://`, `data:`).
5. The link is found in a card, a nested object, a table cell and a list item (rendering test).
6. The rendered anchor has `target="_blank"`, `rel="noopener"`, and its text is the full URL; its style wraps long URLs (`overflow-wrap`/`break-all`).
7. The decision looks at the value only: the same URL under any field name is a link.
8. Existing behaviour kept: other strings, numbers, booleans, nulls, short and long plain texts, arrays and objects render as before; the *JSON brut* switch shows the exact JSON, unchanged, with no link.

## Leaves out

Links inside longer text, Markdown links, docs, README, demo, a `mergeRequest` field in the core's handoffs.
