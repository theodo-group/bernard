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

Redact, then scan, in `createGitRunner`, which the Coder and the local runner share.

- Each part of the factory that reads env vars declares them next to its code, each marked secret or not: a harness's credentials, the Coder runner's session and GitHub tokens, the forges' tokens the local runner gives its sessions, the Jira token. The overlay declares none: the factory knows what it reads. The secrets are the values of every variable marked secret, whichever harness and adapters the project uses, and the credential a login flow got at the terminal; a missing, empty or shorter than 8 characters value is skipped. A few built-in shapes need no variable: GitHub keys, AWS access keys, Anthropic keys, private keys, JWTs.
- Every record line and every handoff is redacted, on its JSON value rather than its text, and a match becomes `[REDACTED:<name>]`.
- Before a record is committed, its folder is staged over `HEAD` in an index of its own, the feature's folder for a published upstream step, and the names and added lines of its files are scanned. The tree that was scanned is the one committed, not the working tree a session may still be writing in, and nothing a session staged outside the folder joins it. A match commits and pushes nothing, and ends the run through `onFatal` with an error that names the file and the rule, never the value. The file stays untracked for a human to remove.
- The slug a passed step returns names the feature's branch, which is pushed: it is scanned too, and a match ends the run the same way, before anything is committed.

## Consequences

- A leak in a file stops the run, where a failing record is otherwise a warning (ADR-0017): a warning would let the run leak again on the next line.
- Only added lines are scanned, so a line an older version missed does not block the later commits.
- The trace is not redacted: it is git-ignored and never committed (see _Trace_ in CONTEXT.md).
- A secret of a shape the list does not know, in a variable the factory does not read, such as a project's own, is not found.
- An adapter that reads a new secret variable declares it in its spec, and the entry point lists the spec with the others: no overlay changes.
