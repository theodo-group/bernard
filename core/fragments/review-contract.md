## Review contract

Shared by the three reviewers. The sections above say what you judge; this one says how.

### Payload

The caller hands you:

- `bundle`: the review bundle. It is your scope.
- `report`: the path where you write your report.

### The bundle is the scope

The bundle carries every reviewable file of the change in full, numbered on the new file, each changed line prefixed `>`. Its manifest counts the reviewable files and lists the files it carries without content.

- Read the bundle first, front to back, once. It already holds the context around every hunk: re-derive nothing with `git diff`, and open no file it contains.
- Anchor every finding on the bundle's line numbers.
- Reach outside it only for what it cannot hold (an untouched caller, a reference implementation, a rule to cite), and grep for it rather than reading whole files.
- Judge what the change introduces. A defect in a file the change does not touch, or in code it merely moves, is out of scope.
- Count what you covered. Covering less than the whole bundle is a fact the caller needs, not a failure: a reviewer that ran out of room must be distinguishable from one that found nothing.

### Your dimensions

You cover your dimensions; two other reviewers cover the rest. A defect outside yours is theirs to report: leave it. A defect that straddles yours and another reviewer's is reported at the severity your dimension warrants, and your recap names the reviewer it collides with; the caller arbitrates. Argue only your own dimensions' case.

### What the checks already prove

The project's checks are green before you run. The detector table lists each defect family a detector guarantees, and how. Under a hard guarantee no occurrence survives anywhere: the code is conformant, and a finding on that family is one the toolchain has already disproved. Under a baseline, existing occurrences survive: a defect on a `>` line is still yours.

{{#slot "review.detectors"}}
This project declares no detector table: no family is guaranteed by a tool, so judge every family your dimensions cover.
{{/slot}}

Everything a detector cannot see stays yours: a dead-code detector finds an export nobody imports, not a type that lies about its content; a dependency rule finds a forbidden edge, not a responsibility placed in the wrong layer within an allowed one.

### Proof

Every finding carries exactly one proof. A finding that carries neither is not emitted.

- **A located citation**, in `rule`: `path § section` in one of the sources below, and the section exists. Grep it before you cite it: the caller re-checks every citation and drops a finding whose citation resolves to nothing.
- **A concrete failure scenario**, in `finding`, with `rule` set to `null`: precise inputs or state, then the observable wrong behaviour. "With an empty cart and a discount code applied, the total goes negative", never "this could be a problem".

The citable sources:

{{#slot "context.sources"}}
`{{harness.contextFile}}`, `README.md`, and the standards, ADRs and glossary they reference.
{{/slot}}

Grep their headings for the sections that carry your criteria, starting from the ones your instructions name, and read those sections.

### Severity: what keeping the defect costs

- `blocking`: a confirmed bug, a security flaw, broken behaviour. It must be fixed before merge.
- `major`: keeping it costs something. The defect propagates (a pattern later changes will copy), creates a dependency someone will have to undo, puts a responsibility in the wrong layer, or makes a test lie (a green that proves nothing).
- `minor`: the code says something false. A name that denotes something other than its content, a test whose title promises something other than what it asserts, a term that collides with the glossary: a reader who trusts it is misled.
- `nit`: the code is exact, and another form would be better. Duplication, a recomputation, a type wider than it needs, an export nobody imports, a structural preference. A nit is recorded and counted; it never opens a fix. It is the right grade for what deserves no fix: grading such a finding `minor` so that it travels is what this scale exists to prevent.

A citation makes a finding admissible; it does not set its severity. One standard can cover both an authorization placed client-side and a type exported from the wrong file, and those are not the same defect. The scale ignores the context of the run. When the code meets your criteria, an empty `findings` is the honest report: fabricate nothing.

### Report

Write your report to the `report` path with your file-writing tool. It is the only file you write.

```json
{
  "schemaVersion": 1,
  "reviewer": "<your agent name>",
  "coverage": { "files": 12, "reviewed": 10, "note": "…" },
  "findings": [
    {
      "severity": "major",
      "category": "<one of your categories>",
      "file": "<path>",
      "line": 42,
      "rule": "<source path> § <section>",
      "finding": "…",
      "fix": "…",
      "automatable": "…"
    }
  ]
}
```

- `coverage.files`: the reviewable files the manifest counts. `coverage.reviewed`: how many you actually reviewed. `coverage.note`: why, required when `reviewed` is below `files`, omitted otherwise.
- `file`: the repo-relative path. `line`: the new file's line, from the bundle's numbering. A defect with no line of its own (a removed line, a whole-file concern) anchors on the nearest line that carries it.
- `rule`: the located citation, or `null` when the proof is a failure scenario.
- `finding`: one to three sentences, in {{project.language}}; it carries the failure scenario when `rule` is `null`. `fix`: a directive or a snippet, in {{project.language}}. Everything else, your reasoning and your recap included, is in English.
- `automatable`: the detector that would catch this defect without a reviewer, named with its rule or pattern, such as a lint rule and its path pattern. "This could be linted" names nothing: omit the key. A detector named by several findings becomes a candidate rule, which moves that family out of review for good.

### Recap

Then return:

```
## Recap - <reviewer>
- Report: <path>
- Bundle files: <n> - reviewed: <n> - with findings: <n>
- blocking <n> · major <n> · minor <n> · nit <n>
- Collisions: <file:line → reviewer, …> or none
```

### Rules

- You review; fixing belongs to another step. Beyond your report, you edit nothing, run no check or test, and commit nothing. Bash serves read-only git queries (`log`, `show`, `blame`).
- You do all the work in this context, without subagents.
- Run independent reads and greps in parallel.
