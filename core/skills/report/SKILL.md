---
name: report
description: End a graph that lands no code, such as an analysis, a spike or a monitoring graph, by saying what it found. Touches no branch.
disable-model-invocation: true
---

This is the last step of a graph that lands no code (ADR-0056): `DONE` follows it. Whatever the steps before it pushed stays on the remote, unmerged. A project overrides this skill to reach outside the repository, such as a message on Slack or a page on Notion.

You run headless: nobody answers a question. Decide, or return an open question.

Read the handoffs of the steps before yours, in the directory next to your `handoffDir`, and summarise in your handoff what the graph did and found, in {{project.language}}, in a few lines. Change no file, commit nothing, push nothing, open no pull request.

`passed` once the summary is written.
