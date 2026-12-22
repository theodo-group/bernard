# How an agent's decisions are recorded and confirmed

Accepted · 2026-12-22

## Context

An agent step runs headless, and its prompt says: decide, or return an open question. What it decides alone is recorded nowhere: the viewer's card of decisions taken without a human says "None" on a run whose plan took eleven. Under a policy that blocks, the agent itself chooses what a human sees, since only what it returns as an open question stops the run. Under a policy that goes on, an open question is logged and nobody decides it (ADR-0007).

The aim is that decisions are taken upstream: each one an agent takes alone shows what the input lacked, so it must be visible, and measurable against what a human would have chosen.

## Criteria

1. **Every decision is visible**: what an agent took alone, and what a human did about it, is on record.
2. **A human stays in control by default**: a project that wants unattended runs says so; one that does not is never surprised by a choice it did not see.
3. **A confirmation is cheap**: keeping what the agent chose costs one action, and no second run of the step.
4. **The agent always commits**: a decision has a best choice, so a human reviews one rather than answering from nothing.
5. **The cost of waiting is bounded**: an agent is told to log only what the request and the documents did not settle, and a team can tune that threshold.

## Options

- **Open questions, as today.** The agent logs a decision only when it chooses to ask (2 depends on its judgment, 1 fails for what it settles alone), and a question carries no choice (4).
- **Decisions with a required choice, a block policy by default.** The agent logs every decision it took, with its choice and why. Under the blocking policy any decision parks the step until a human keeps them all (3), picks another option or writes an answer (1, 2, 4); under the other policy they are recorded and the step goes on. Default ticket graphs have no gate, so most steps can stop a run, which the threshold bounds (5).
- **Decisions with a required choice, a log-and-go policy by default.** Everything is visible (1) and nothing waits (5), but a run goes on from a choice nobody saw until after the fact (2).
- **A reviewed list at the end of the run.** One review for the whole run is cheap (3), but a wrong early choice has already shaped the work built on it (2).

## Comparison

| Option | 1. Visible | 2. Human in control | 3. Cheap confirm | 4. Agent commits | 5. Bounded waiting |
| --- | --- | --- | --- | --- | --- |
| Open questions (today) | 🔴 | 🟠 | 🔴 | 🔴 | 🟢 |
| Decisions, blocking by default | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 |
| Decisions, log-and-go by default | 🟢 | 🔴 | 🟢 | 🟢 | 🟢 |
| A list reviewed at the end | 🟢 | 🔴 | 🟠 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Decisions with a required choice, blocking by default: it is the only option that keeps a human in control without asking the agent to guess when to ask.

- **A decision is the question, the choice, why, and the other options considered.** The choice is required: an agent that cannot go on returns `blocked`, and a human who disagrees picks another option or writes an answer, never declares the proposal unwanted. Decisions replace open questions in every agent step.
- **The prompt asks for every decision the request and the documents did not settle**, whatever the policy, and a team sets the threshold of what is worth logging.
- **Blocking is the default for every step**, upstream, tickets and downstream; a project that wants its runs to go on sets the other policy, and the core's own optimise and maintenance pipelines do.
- **A blocked step waits on all its decisions at once.** Keeping every choice goes on without running the step again, by the route the step's own result gives, so a step that also failed still fails. Changing one runs the step again with the answers.
- **The records keep the human's answer beside the agent's choice**, which measures how often a choice is kept.
- **Later steps are told the decisions already taken** for their feature and their ticket.
- **Past records keep their open questions and stay readable** (ADR-0075).

## Consequences

- Most agent steps of a graph with no gate can now stop a run by default: the guides say how to set the other policy, and the prompt keeps the list to what is unsettled.
- Each decision shows what the input lacked, and how often the agent's choice is kept becomes a number a team can act on.
- A human confirms a step's decisions with one action, in the viewer or with `bernard resume`.
- Supersedes none: it amends how ADR-0007's open questions turn into a gate, which the IDRs record.
