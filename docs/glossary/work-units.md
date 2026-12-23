# Work units

**Feature**:
The scope one run of a pipeline delivers, from the documents in its folder to pull requests the team has reviewed.

**Identifier**:
A name that points at one thing of a run: a feature's name, a ticket's id, a step's id, a handoff's name, a branch, a decision's id, a session. Each is a branded type of `packages/contracts/src/ids.ts`, so one cannot stand for another. A string becomes one only by parsing, where it enters the factory: a command line, the config, a record, a handoff, a harness's or a forge's output.

**Ticket**:
The smallest implementable unit of a feature, with its own acceptance criteria. A pull request delivers one or more tickets.
_Avoid_: slice, task, story

**Owner**:
What a record, an attempt or a message belongs to: a feature, or one of its tickets. `Owner` of `packages/contracts/src/owner.ts` writes each of its names, the record's, the actor's id, the label a message prints.

**Ticket graph**:
The steps a ticket goes through, from its start to `DONE`, and where each step's results go. It ends on an **Ending**, which `DONE` follows directly. A pipeline declares one or more, by name; with several, each ticket names its own. A graph may call segments from the pool.
_Avoid_: ticket flow, delivery pipeline, workflow

**Stacked ticket**:
A ticket whose branch starts from the branch of the ticket it depends on, because the team approved that one without merging it yet. A ticket stacks on one ticket at most.
_Avoid_: chained ticket, child branch

**Base branch**:
The branch a ticket's branch starts from and its pull request targets: the branch of the ticket it stacks on, its feature branch, or with `per-ticket` the pipeline's base branch. A pipeline's base branch, `baseBranch`, `main` by default, is where its feature branches start and end up merged.
_Avoid_: target branch, trunk, parent branch

**Feature pull request**:
The one pull request per feature, from its feature branch to the base branch, which the **Downstream**'s `ready-for-review` opens, or that of an upstream graph that ends the feature (IDR steps-and-endings). Its title is a Conventional Commits line from the feature's documents or the **Feature input**, set once at creation; its description holds the path of the feature's `plan.md` when there is one, the line that closes the feature's issue when the project writes one, and the `featureSection` of the `describe` handoff's `description`, which rewrites it whole on each run and shows the screenshots the tickets pushed, when there are any. A ticket whose graph ends on `merge` lands on the feature branch with no pull request of its own; one that ends on `ready-for-review` keeps its own, which the team merges. Under `per-ticket`, a ticket's code lands on the base branch, so this pull request holds only the feature's documents, the tickets and the reports.

**Ending**:
The last step of a ticket graph, of a **Downstream**, or of an upstream graph that ends the feature, which `DONE` follows directly: a call to the core segment `merge`, which lands the branch on its merge target; a call to `ready-for-review`, which opens the pull request and makes it ready for the team; or an agent step named `report`, which lands no code. A graph has exactly one, and the config load refuses a graph where `DONE` follows anything else, a gate included (IDR steps-and-endings).
_Avoid_: closing step, finish step, terminal step

**Downstream**:
The graph that ends a feature, `downstream` in a pipeline, written like a **Ticket graph**. It runs on the feature branch once every ticket is `DONE`, targets the pipeline's base branch, and ends on an **Ending**. A pipeline whose upstream graph has no `tickets` step never runs it. Its default is `sync`, then `ready-for-review`, which opens the **Feature pull request**.
_Avoid_: closing graph, feature ending, post-delivery

**Pull request mode**:
`per-feature` or `per-ticket`, a pipeline's setting, `delivery.pullRequests`, for where its tickets' pull requests go: `per-feature` (the default) into the feature branch, `per-ticket` into the base branch, each holding only the ticket's code (IDR branches-and-pull-requests).
_Avoid_: delivery mode, PR strategy

**Feature branch**:
`feat/<feature>-<slug>` by default, the overlay's `branches.feature`: the branch a feature's upstream steps commit their documents on, that its tickets start from and merge into. Its first step names it with a slug; until then it is the template cut at the slug, `feat/<feature>` by default, unpushed.
_Avoid_: epic branch, integration branch

**Slug**:
The short kebab-case name a feature's first step returns in its outcome, for the feature branch. Only a passed result's slug names it, and the first one does for good: a run that starts again on a named feature branch keeps its slug, in the `start` line of the feature's record.
_Avoid_: branch name, title

**Tracker key**:
The key of the tracker issue that a feature started from or that a ticket follows, whether the team created it or Bernard created it for the ticket, such as `DATA-12` in Jira, `#331` in GitHub or `1201234567890123` in Asana. The adapter names the feature of an issue: `data-12` for `DATA-12` in Jira, `issue-331` for `#331` in GitHub, `task-1201234567890123` for `1201234567890123` in Asana.
_Avoid_: issue id, Jira id

**Tracker event**:
Where an actor stands, as its tracker issue shows it: `started` while a step runs, `inReview` at a gate, `blocked` on decisions or a retry, and `done`. `adapters.tracker.statuses` maps each one to a status of the project's workflow in Jira, to options of fields of the project board in GitHub, and to a section of the project, options of its custom fields and a completion in Asana.
_Avoid_: transition, status

**Feature input**:
The specification a feature started from a tracker issue carries in the `start` line of its record: the issue's summary and description, in Markdown. The feature's own steps get it in their request.
