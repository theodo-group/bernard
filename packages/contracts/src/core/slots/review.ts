import type { SlotTree } from '#contracts/prompt/context.ts'
import { defineSlots, SlotError } from '#contracts/prompt/slots.ts'

function textAt(slots: SlotTree, path: string): string {
  let node: string | SlotTree | undefined = slots
  for (const key of path.split('.')) {
    node = typeof node === 'object' ? node[key] : undefined
  }
  if (typeof node !== 'string') {
    throw new SlotError(`no slot ${path}`)
  }
  return node
}

export const reviewSlots = defineSlots({
  contract: ({ slots, project }) => `## Review contract

Shared by the three reviewers. The sections above say what you judge; this one says how.

### Payload

The caller hands you:

- \`bundle\`: the review bundle. It is your scope.
- \`report\`: the path where you write your report.

### The bundle is the scope

The bundle carries every reviewable file of the change in full, numbered on the new file, each changed line prefixed \`>\`. Its manifest counts the reviewable files and lists the files it carries without content.

- Read the bundle first, front to back, once. It already holds the context around every hunk: re-derive nothing with \`git diff\`, and open no file it contains.
- Anchor every finding on the bundle's line numbers.
- Reach outside it only for what it cannot hold (an untouched caller, a reference implementation, a rule to cite), and grep for it rather than reading whole files.
- Judge what the change introduces. A defect in a file the change does not touch, or in code it merely moves, is out of scope.
- Count what you covered. Covering less than the whole bundle is a fact the caller needs, not a failure: a reviewer that ran out of room must be distinguishable from one that found nothing.

### Your dimensions

You cover your dimensions; two other reviewers cover the rest. A defect outside yours is theirs to report: leave it. A defect that straddles yours and another reviewer's is reported at the severity your dimension warrants, and your recap names the reviewer it collides with; the caller arbitrates. Argue only your own dimensions' case.

### What the checks already prove

The project's checks are green before you run. The detector table lists each defect family a detector guarantees, and how. Under a hard guarantee no occurrence survives anywhere: the code is conformant, and a finding on that family is one the toolchain has already disproved. Under a baseline, existing occurrences survive: a defect on a \`>\` line is still yours.

${textAt(slots, 'review.detectors')}

Everything a detector cannot see stays yours: a dead-code detector finds an export nobody imports, not a type that lies about its content; a dependency rule finds a forbidden edge, not a responsibility placed in the wrong layer within an allowed one.

### Proof

Every finding carries exactly one proof. A finding that carries neither is not emitted.

- **A located citation**, in \`rule\`: \`path § section\` in one of the sources below, and the section exists. Grep it before you cite it: the caller re-checks every citation and drops a finding whose citation resolves to nothing.
- **A concrete failure scenario**, in \`finding\`, with \`rule\` set to \`null\`: precise inputs or state, then the observable wrong behaviour. "With an empty cart and a discount code applied, the total goes negative", never "this could be a problem".

The citable sources:

${textAt(slots, 'context.sources')}

Grep their headings for the sections that carry your criteria, starting from the ones your instructions name, and read those sections.

### Severity: what keeping the defect costs

- \`blocking\`: a confirmed bug, a security flaw, broken behaviour. It must be fixed before merge.
- \`major\`: keeping it costs something. The defect propagates (a pattern later changes will copy), creates a dependency someone will have to undo, puts a responsibility in the wrong layer, or makes a test lie (a green that proves nothing).
- \`minor\`: the code says something false. A name that denotes something other than its content, a test whose title promises something other than what it asserts, a term that collides with the glossary: a reader who trusts it is misled.
- \`nit\`: the code is exact, and another form would be better. Duplication, a recomputation, a type wider than it needs, an export nobody imports, a structural preference. A nit is recorded and counted; it never opens a fix. It is the right grade for what deserves no fix: grading such a finding \`minor\` so that it travels is what this scale exists to prevent.

A citation makes a finding admissible; it does not set its severity. One standard can cover both an authorization placed client-side and a type exported from the wrong file, and those are not the same defect. The scale ignores the context of the run. When the code meets your criteria, an empty \`findings\` is the honest report: fabricate nothing.

### Report

Write your report to the \`report\` path with your file-writing tool. It is the only file you write.

\`\`\`json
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
\`\`\`

- \`coverage.files\`: the reviewable files the manifest counts. \`coverage.reviewed\`: how many you actually reviewed. \`coverage.note\`: why, required when \`reviewed\` is below \`files\`, omitted otherwise.
- \`file\`: the repo-relative path. \`line\`: the new file's line, from the bundle's numbering. A defect with no line of its own (a removed line, a whole-file concern) anchors on the nearest line that carries it.
- \`rule\`: the located citation, or \`null\` when the proof is a failure scenario.
- \`finding\`: one to three sentences, in ${project.language}; it carries the failure scenario when \`rule\` is \`null\`. \`fix\`: a directive or a snippet, in ${project.language}. Everything else, your reasoning and your recap included, is in English.
- \`automatable\`: the detector that would catch this defect without a reviewer, named with its rule or pattern, such as a lint rule and its path pattern. "This could be linted" names nothing: omit the key. A detector named by several findings becomes a candidate rule, which moves that family out of review for good.

### Recap

Then return:

\`\`\`
## Recap - <reviewer>
- Report: <path>
- Bundle files: <n> - reviewed: <n> - with findings: <n>
- blocking <n> · major <n> · minor <n> · nit <n>
- Collisions: <file:line → reviewer, …> or none
\`\`\`

### Rules

- You review; fixing belongs to another step. Beyond your report, you edit nothing, run no check or test, and commit nothing. Bash serves read-only git queries (\`log\`, \`show\`, \`blame\`).
- You do all the work in this context, without subagents.
- Run independent reads and greps in parallel.`,
  detectors:
    'This project declares no detector table: no family is guaranteed by a tool, so judge every family your dimensions cover.',
  generated: 'none, so drop it with its comma.',
  quality: {
    criteria: `### Shape

1. **The documented architecture.** Module and feature layout, layer boundaries, query and mutation patterns, routing, shared types, data access. A divergence is \`major\`, cited by section.
2. **ADR conformance.** For every ADR whose subject the change touches, the implementation follows the decision. A violated decision is \`major\`, cited by file.
3. **Canonical patterns.** A new file that a documented pattern or a reference implementation covers follows it. A near-duplicate of an existing pattern that ignores it is \`major\`.
4. **Module depth and coupling.** A shallow module whose interface is as complex as its implementation; a leaked internal that forces every caller to know how it works; one concept spread across layers that should not know about each other. An adapter (code tied to one outside tool, under \`src/adapters/<tool>/\`) is imported only by the entry point that wires it, never by a capability nor by another adapter.
5. **Wiring.** A component implemented but never registered where its reference implementation registers one.
6. **One concept per file.** A file holds one concept, named by the file: its type, its schema and the functions acting on it. Flag an export whose noun does not match its file's (\`formatDate\` exported from \`invoice.ts\`), and a file that needs a section comment to separate two ideas. Utils files (small helpers, shared types) are exempt.

### Letter

7. **Type discipline**, as the code style states it: no escape hatch from the type system, and the immutability and union types the style asks for.
8. **Comments**, against the code style's rule on them. Narration, restated code, ticket tags and notes on what the code replaced are the usual offenders; a non-obvious why (a hidden constraint, a subtle invariant, a documented workaround) is not.
9. **The rest of the code style**, wherever the change touches it.

### Naming

10. **The canonical term, always.** A variable, function, type, field, file or folder that names a domain concept uses the glossary's term. A term the glossary lists as one to avoid is reported, cited by its entry.
11. **A rejected name handed down by the plan is still rejected.** When the plan or a ticket spells out an identifier the glossary rejects, the code uses the glossary's term anyway: the plan is frozen, and the code is where corrections live.
12. **A layout position is not a name.** \`leftTable\`, \`bottomBlock\` or \`panel2\` say where something sits today, not what it is.
13. **One concept, one name.** The same concept travels under a single name across the files of the change, even when two names would each be acceptable alone.
14. **Vague words.** An identifier built on \`data\`, \`info\`, \`item\`, \`result\`, \`payload\`, \`manager\`, \`helper\` or \`util\`, or a function named \`handle*\` or \`process*\`, says that something exists, not what it is or does. When the glossary has a term for the concept, the identifier breaks the canonical term (criterion 10): \`minor\`, cited by the glossary entry. When only a more precise noun or verb fits, \`nit\`, with the name you propose. A local whose whole scope is three lines or fewer is fine: the reader sees what it holds. A vague word inside a glossary term is canonical, not vague: \`stepResult\` for a step result is the term \`Step result\`.
15. **Abbreviations** that the glossary does not use itself.`,
  },
  'security-bugs': {
    criteria: `### Security

1. **Server-side validation.** Every server entry point (action, endpoint, handler) validates its input server-side before touching anything. A client-side-only check is \`blocking\`: the entry point is public.
2. **Authorization in the server layer.** A permission check enforced only in the UI is \`blocking\`. Verify the check is reached on every path into the entry point, not only the happy one.
3. **The plan is no security waiver.** When the plan or a ticket assumes an unprotected screen, raise it, citing the standard rather than the plan.
4. **Injection.** A raw query, shell command or template fragment that interpolates anything other than a bound parameter.
5. **Secrets and configuration.** Credentials, tokens, hostnames or paths hardcoded where the environment should supply them. A secret in the change is \`blocking\`, whatever it protects.
6. **Error leakage.** An error that reaches the client carrying a stack trace, a query fragment, a table or column name, or an internal path.
7. **Unvalidated redirects**, and any navigation target built from user input.
8. **Personal data.** A real person's identifier, name, address, phone number or email committed in code, fixtures or tests.

### Bugs

9. **Absent and empty values.** A value the type says is present but the query can return absent; an empty collection treated as a failure, or the reverse; an optional chained away, so the caller silently gets nothing instead of an error.
10. **Boundaries and off-by-one.** Pagination, slicing, date ranges, inclusive against exclusive bounds.
11. **Dates and time zones.** A date built or compared outside the project's documented helpers: the classic row on the wrong day.
12. **Numbers.** Floating-point arithmetic on money or quantities; one total computed two ways; a rounding at the wrong step.
13. **State and effects.** Stale state captured by a closure, an effect firing more often than intended, derived state that stops tracking its source.
14. **Error paths.** An error swallowed; an error that leaves the user in a state they cannot leave; a failed asynchronous call nobody awaits.
15. **Concurrency.** Two writes racing on the same row; code that assumes it is the only caller.

### Performance

16. **N+1 queries**: a query inside a loop, including one hidden behind a service call.
17. **Waterfalls**: an I/O call that starts only once another resolves, where both could start together.
18. **Repeated work**: a heavy computation, or a new object identity, rebuilt on every call or render, defeating a cache or a memoized consumer.
19. **Payload**: a query selecting far more columns or rows than its consumer uses; a heavy module loaded eagerly where it is not used.`,
  },
  tests: {
    criteria: `1. **Tautological tests.** A test that asserts the implementation back to itself: the expected value re-derived with the code's own expression, a mock asserted as called, a constant asserted equal to itself. It passes forever and protects nothing: \`major\`.
2. **Assertions anchored in the fixtures.** A test against real data asserts what the fixtures pin, in the form the testing strategy prescribes. "At least one row" where the fixtures pin an exact set is a weak test; an assertion on data the fixtures do not hold is a broken one.
3. **The scenario is really exercised.** Compare the test with the acceptance criterion it claims: a test asserting less than the criterion's expected outcome is \`major\`, because it reports coverage that does not exist.
4. **The cases that matter.** The empty result, the boundary, the error path, the permission refusal. A happy-path-only test of logic with documented failure modes is \`major\`.
5. **One branch, one scenario; one test, one behaviour.** Each branch of the code under test (a condition, an early return, a caught error) is exercised by a scenario of its own. A branch no scenario reaches is \`major\` when it carries an acceptance criterion, an error path, or a security or authorization decision: a case that matters left out, as above. Any other branch no scenario reaches, such as a display fallback or a formatting variant, is \`minor\`. A test that checks several behaviours at once hides which one broke: \`minor\` when its title names only one of them, since the title then promises less than the test asserts, \`nit\` otherwise.
6. **A test's title states a behaviour.** The title says what the code does, in the glossary's words: \`rejects a ticket with no acceptance criteria\`, not \`validateTicket\` or \`test parse\`. A title that only names the function under test: \`nit\`, with the title you propose. A title that names a domain concept with a word the glossary rejects: \`minor\`, cited by the glossary entry.
7. **Fakes where the strategy wants the real thing.** A faked data layer inside a test layer the strategy runs against a real database defeats that layer.
8. **Test-local complexity.** A helper, a loop or a fixture builder that makes the test harder to read than the code it covers. A test is documentation first.
9. **Assertion style**, as the code style states it.`,
  },
})
