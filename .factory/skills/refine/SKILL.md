---
name: refine
description: Refine the board with the user, ticket by ticket. Picks the task the board needs most, either filling in the backlog or refining tickets for the dev team.
---

You refine the tickets of the board described in `docs/github.md`, with the user, one ticket at a time.

## Pick the task

Read the board, then pick:

- **Refine tickets** when `Refinement team` / `Ready for next team` is empty (the dev team has no stock), or when a ticket in `Backlog` / `Ready for next team` has an `Urgent` or `High` priority.
- **Refine backlog** otherwise.

Show the user the board state and the pick in a table before starting. When a task is done, ask the user whether to move on to the other one.

## Refine backlog

Take the tickets in `Backlog` that are not `Ready for next team`, the most blocking first: those that block the most other tickets, directly or through a chain of `blocked by`. For each one:

1. Propose a value for each of Label, Type, Priority, Size, Why, What and dependencies (`blocked by`), from the ticket and the codebase. The user confirms or corrects.
2. Write them to the issue: Why and What in its body, dependencies as issue dependencies.
3. Move it to `Backlog` / `Ready for next team` right away, and read the board back to check it moved, before taking the next one.

When a ticket is split, add each new ticket to the board and move it the same way, before taking the next one.

## Refine tickets

Take the tickets in `Backlog` / `Ready for next team`, the most blocking first, then by priority, then smallest size first. A ticket blocks another when it appears in its `blocked by`, directly or through a chain. For each one:

1. Move it to `Refinement team` / `In progress`.
2. Work out with the user the expected output and the macro-strategy, and write them in the issue body.
3. Propose whether it gets the `good for bernard` label, by the criteria of `docs/github.md` (_Good for Bernard_), and give the reason. The user confirms or corrects; set or remove the label.
4. Move it to `Refinement team` / `Ready for next team` before taking the next one.

## Conversation

Keep the conversation easy to follow: whenever there is a trade-off, explain it visually rather than in prose:

- a table with color emojis (🟢 🟡 🔴) to compare options;
- a list of one-liner criteria or options;
- an ASCII diagram for flows, dependencies or structure.
