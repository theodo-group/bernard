# Recipes

Each recipe changes your overlay in a few lines. Pick what you want to do, copy the snippet, then commit `.factory/`, with the generated files when `bernard sync` changed them.

**Change the review and the prompts**

- [add a check to the review](recipes/review-and-prompts.md#add-a-check-to-the-review)
- [give a reviewer your own criteria](recipes/review-and-prompts.md#give-a-reviewer-your-own-criteria)
- [replace a core prompt](recipes/review-and-prompts.md#replace-a-core-prompt)
- review [docs and demo tickets](recipes/review-and-prompts.md#review-docs-and-demo-tickets-apart), or [the pages a viewer ticket changes](recipes/review-and-prompts.md#review-the-pages-a-viewer-ticket-changes), in their own graph

**Change the pipeline**

- [add a step](recipes/graphs.md#add-a-step-to-the-delivery-graph), or [remove a step or a gate](recipes/graphs.md#remove-a-step-or-a-gate)
- [route a failure](recipes/graphs.md#route-a-failure-by-its-class)
- [run a step on another model](recipes/graphs.md#run-a-step-on-another-model)
- [restrict what a step may write](recipes/graphs.md#restrict-what-a-step-may-write)
- [use several graphs](recipes/graphs.md#deliver-tickets-through-different-graphs), [several pipelines](recipes/graphs.md#run-different-kinds-of-work-through-named-pipelines), or [share steps between them](recipes/segments.md#share-a-chain-of-steps-between-graphs)
- [have a human accept an ADR before the tickets](recipes/graphs.md#have-a-human-accept-an-adr-before-the-tickets), or [send a gate's changes back to an agent step](recipes/graphs.md#send-a-gates-changes-back-to-an-agent-step)
- [end a graph](recipes/graphs.md#end-a-graph), or [override a core segment](recipes/segments.md#override-a-core-segment)
- [give a ticket the report of a spike](recipes/graphs.md#give-a-ticket-the-report-of-a-spike)

**Act on a run**

- [block a ticket by hand](recipes/operate.md#block-a-ticket-by-hand), or [start it afresh](recipes/operate.md#start-a-ticket-afresh)
- [let a step write outside its scope](recipes/operate.md#let-a-step-write-outside-its-scope)
- [clean up the project every day](recipes/maintenance.md)
- [improve your overlay from past runs](recipes/operate.md#suggest-improvements-to-your-overlay-from-past-runs)

**Change a tool**

- [switch harness](overlay.md#switch-harness), or [change forge](overlay/forge.md#set-your-forge)
- start a feature [from a Jira issue](overlay/tracker.md#start-a-feature-from-a-jira-issue), [from a GitHub issue](overlay/tracker.md#start-a-feature-from-a-github-issue), or [from an Asana task](overlay/tracker.md#start-a-feature-from-an-asana-task)
- [run without Coder](overlay/runner.md#run-on-my-machine), or [on a local Coder](overlay/coder.md#run-a-local-coder)
