## Steps

1. Read the ticket, `{{paths.features}}/<feature>/tickets/<ticket>-*.md`, then `git status` and `git diff`: build on the work an earlier attempt left.
2. Fix each acceptance criterion by the rules above, only in the files of the ticket's scope. One that needs another file becomes an open question that names the file.
3. Run the checks, fix what they report, and repeat until they are green. Stop when two rounds in a row leave the same failure: end `failed` with `checks-red`, quoting it.

**Done when** every criterion is met or has an open question, and the checks are green. Commit nothing.

**The checks:**

{{#slot "checks.command"}}
The check command documented in `{{harness.contextFile}}`: format, lint, type-check, tests.
{{/slot}}