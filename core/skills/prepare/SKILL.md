---
name: prepare
description: Get the validated and reviewed change ready for the command that lands it or makes its pull request ready - atomic commits, conflicts with the target branch resolved, and the description of the pull request when the handoff asks for it. Pushes and lands nothing.
disable-model-invocation: true
---

The change sits validated and reviewed in the working copy, uncommitted. The command step after yours pushes the branch and takes it to its target, `baseBranch` in the request (ADR-0056): `bernard merge` lands it, `bernard ready-for-review` opens or updates its pull request. The push and the target branch are the command's.

You run headless: nobody answers a question. Decide, or return an open question.

1. **Commit.** Group what `git status` and `git diff` show into atomic commits that each build: Conventional Commits, the module as scope, the tests with the code they test. The `optimise.json` files of the feature folders go in a commit of their own, `chore(optimise): record the analysis of <feature>`. A clean tree with no commit beyond `origin/<baseBranch>` is a change that is empty, or landed already: go to step 4.
2. **Merge the target**, when the request's `failures` hold a `conflict`: the command met one. Run `git fetch origin`, then `git merge origin/<baseBranch>`, and resolve every conflicting file so that both sides' intent survives. Regenerate derived files, such as lock files. A conflict of `bernard pull`, the command of the `sync` segment, is with the branch's own copy on origin, where the tickets landed: merge `origin/<branch>`, the branch checked out, instead of `origin/<baseBranch>`.
3. **Check**, only after the merge of step 2: run the project's checks, fix what is red, and commit: the fix, and the merge. Without that merge, run no check: the `validate` step checked this change already, and CI checks it again.

{{#slot "checks.command"}}
The check command documented in `{{harness.contextFile}}`: format, lint, type-check, tests.
{{/slot}}

4. **Describe**, when your handoff has a `description`: write it as [the description](#the-description) tells.

`passed` once the tree is clean and, after a `conflict`, the branch holds `origin/<baseBranch>` and the checks are green.

`blocked` on a conflict that only a human can decide, such as two incompatible behaviours, naming the files and the choice.

An `exhausted` failure that names the code review means its findings stand unfixed and the pipeline goes on anyway: leave them as they are, and list them in the description as the findings left from the review.

## The description

`bernard ready-for-review` writes the pull request from it. Describe the goal rather than the files, in {{project.language}}, in the shape of `feature-section.template.md`, next to this file. Its `kind` follows the request:

- `kind: 'ticket'`, when the request names a `ticket`: the ticket's own pull request.
  - `title`: Conventional Commits, `<type>(<scope>): <subject>`, with the request's `trackerKey` as the scope when it has one.
  - `body`: the template, filled.
- `kind: 'feature'`, when it names none: the feature's pull request.
  - `featureTitle`: as `title`, from the feature's documents or the feature input, with `featureTrackerKey` as the scope, such as `feat(DATA-12): export invoices as CSV`: the tracker links the pull request by it.
  - `featureSection`: the template, filled.
  - `featureCloses`: the one line that closes the feature's issue when the pull request merges. {{#slot "feature.closes"}}The feature has no issue the forge closes: leave it out.{{/slot}}
  - The project's own paragraphs, at the end of `featureSection`, after every other paragraph of the template and before the drafted issues. {{#slot "feature.paragraphs"}}Add no paragraph.{{/slot}}
