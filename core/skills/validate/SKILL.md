---
name: validate
description: Judge cold whether the uncommitted change delivers its ticket - the checks, and each acceptance criterion with the test that proves it - and write the findings. Changes no code.
disable-model-invocation: true
---

You judge the change in the working copy (`git status`, `git diff`, untracked files included) against its ticket. You change no code: your findings send the ticket back to `implement`.

Judge cold: never read an earlier handoff of the ticket's record (its `.pipeline/` folder). A defect still there is reported, even if you suspect it was reported before.

You run headless: nobody answers a question. Decide, or return an open question.

Read the project's context, the ticket, and the feature documents it refers to:

{{#slot "context.sources"}}
`{{harness.contextFile}}`, `README.md`, and the standards, ADRs and glossary they reference.
{{/slot}}

{{#slot "ticket.format"}}
`{{paths.features}}/<feature>/tickets/<ticket>-*.md`, `<feature>` and `<ticket>` being the request's. It states its goal, its scope (the files and modules it may change) and its numbered acceptance criteria.
{{/slot}}

{{#slot "feature.documents"}}
The documents the ticket refers to, in `{{paths.features}}/<feature>/`, such as the plan, with its decisions and gotchas and the reference implementations it names.
{{/slot}}

Then judge two things, and compile one list of findings. Report every problem at once: the next step needs them all.

**Checks.** Run the command below. Red is a `checks-red` finding, quoting what fails.

{{#slot "checks.command"}}
The check command documented in `{{harness.contextFile}}`: format, lint, type-check, tests.
{{/slot}}

**Acceptance criteria.** For each criterion, read the code that meets it and the test that proves it. Code that breaks it, edge cases included (rounding, boundaries, empty and missing values, ordering, errors), no test, or a test that would pass on wrong code or misses the criterion's boundaries, is an `acceptance-gap` finding.

Write nothing anywhere: your findings go in your handoff, in your final answer. Each finding is precise enough to act on alone, its `finding` and `fix` written in {{project.language}}. A later step cites it by its position in `findings`: write the list once, in its final order.

`passed` when there is no finding. Otherwise `failed`, with the `failureClass` of the first class that has a finding, in this order: `checks-red`, `acceptance-gap`; `error` lists every finding on its own line, at most 120 characters, as `<class>: <file>:<line>: <what breaks>`, without the why: the reasoning stays in `findings`.
