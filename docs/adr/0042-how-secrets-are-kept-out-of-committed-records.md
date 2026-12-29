# How secrets are kept out of committed records

Accepted · 2026-11-02

## Context

A ticket's record and the handoffs of its steps are committed on its branch and pushed (ADR-0017, ADR-0025). What goes in them comes from a session's output: an error that echoes a token, a handoff that quotes an environment. A secret that gets there reaches the forge, and stays in its history. A session can also write a file straight into the record's folder, which the runner commits with the rest.

## Criteria

1. **No secret on the forge**: neither in a line or handoff the runner writes, nor in a file a session wrote in the record.
2. **A record keeps its use**: a leak in a line should not lose the line, and an old miss should not block every later commit.
3. **Every runner behaves the same**: Coder and local, and any later git runner.
4. **Explicit, and simple**: the code that reads a variable says whether it is a secret; no new tool to install.

## Options

- **Redact only.** The runner replaces known values and built-in shapes in what it writes. A file a session wrote itself is committed as it is (1 fails for it).
- **Scan only.** The runner refuses any commit that holds a match. A line with a token then crashes the run, though the line could be kept with the token replaced (2).
- **Redact, then scan.** The runner redacts what it writes (lines, handoffs), then scans the added lines of the staged record before committing, and crashes on a match. Both kinds of leak are met (1), a line keeps its use (2), and one place serves every runner (3). The patterns are a short list, so a secret of another shape goes through unless the factory reads it from a variable it marks secret (4).
- **A secret-scanning tool, such as gitleaks.** Broad rules, but a binary every runner's machine and Coder template must carry (4), and its rules are not tied to the factory's variables.

## Comparison

| Option | 1. No secret on the forge | 2. A record keeps its use | 3. Same everywhere | 4. Explicit, simple |
| --- | --- | --- | --- | --- |
| Redact only | 🟠 | 🟢 | 🟢 | 🟢 |
| Scan only | 🟢 | 🔴 | 🟢 | 🟢 |
| Redact, then scan | 🟢 | 🟢 | 🟢 | 🟢 |
| gitleaks | 🟢 | 🟠 | 🟠 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Redact, then scan. The only option that meets every criterion: a leak in what the factory writes costs the value and not the line, and one it did not write is refused.

- **The factory knows what it reads.** Each part that reads a variable declares it next to its code, secret or not, and the overlay declares none. A few well-known shapes are secrets whatever variable they come from.
- **What the factory writes in a record is redacted**, on its value rather than its text.
- **What a session wrote in a record is scanned before it is stored.** What was scanned is what is stored, not a working tree a session may still be writing in.
- **A match stores nothing and ends the run**, with an error that names the file and the rule, never the value.
- **A name a session chose is scanned too** when it ends up on the forge, as the name of the feature's branch does.

## Consequences

- A leak in a file stops the run, as a warning would let it leak again on the next line. A human removes the file.
- Only what is added is scanned, so a line an older version missed does not block the later ones.
- A secret of a shape the list does not know, in a variable the factory does not read, such as a project's own, is not found.
- An adapter that reads a new secret declares it: no overlay changes.
