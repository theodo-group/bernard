# How a step's handoff is written and checked

Accepted, amended by ADR-0058 · 2026-10-22

## Context

ADR-0006 typed the handoffs, but left them in the skills' text: each skill wrote its own JSON file to its `handoffDir`, from an example in its instructions, and nothing checked it. Changing a skill could change the format of its handoff as a side effect, and break the next step of the chain without anyone noticing.

## Criteria

1. **The handoff's format is enforced**: changing a skill could change the format of its handoff as a side effect, and break the next step of the chain without anyone noticing.
2. **A mismatch caught in the session**: a mismatch found once the session is over costs a whole rerun.
3. **Each reader its part**: the orchestrator and the next steps read different things, and the outcome's fields are the same for every skill.
4. **The step sets the contract**: the next steps read what the step hands off, whatever skill it runs. Amended by ADR-0052: it followed the skill.

## Options

- **The skill writes its handoff file, checked after the session.** A mismatch found once the session is over costs a whole rerun (2), and each skill's JSON example drifted from its schema (1).
- **One answer constrained by the schema of the step's handoff, with an `outcome` and a `handoff`.** A field the next step relies on is enforced in the session, so changing a skill can no longer change its handoff's format as a side effect (1, 2). Its two keys are for two readers: `outcome` for the orchestrator, `handoff` for the next steps (3). The schema is the handoff the step names (4).
- **The outcome inside the handoff.** The orchestrator and the next steps read different things, and the outcome's fields are the same for every skill (3).
- **Schemas keyed on the skill.** Two steps that run one skill share its contract, whatever the next steps need from each (4).
- **Schemas keyed on the step's id.** A segment call's copy of a step has the id `<call>--<step>`, so a schema keyed on the expanded id misses it, and a fallback to the skill's schema brings the skill keying back (4).

## Comparison

| Option | 1. Format enforced | 2. Caught in the session | 3. Each reader its part | 4. The step sets it |
| --- | --- | --- | --- | --- |
| The skill writes its file, checked after | 🟠 | 🔴 | ⚪ | ⚪ |
| One constrained answer, `outcome` and `handoff` | 🟢 | 🟢 | 🟢 | 🟢 |
| The outcome inside the handoff | ⚪ | ⚪ | 🔴 | ⚪ |
| Schemas keyed on the skill | ⚪ | ⚪ | ⚪ | 🔴 |
| Schemas keyed on the step's id | ⚪ | ⚪ | ⚪ | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

One answer constrained by the schema of the handoff the step names, with an `outcome` and a `handoff`. A step's session ends with one answer, constrained by that schema, with two keys for two readers:

- `outcome` is what the orchestrator branches on and logs: `result`, `failureClass`, `error`, `openQuestions`, `tickets`.
- `handoff` is what the next steps read: the fields of the handoff's schema.

Amended by ADR-0052: a handoff is a named schema, tied to no skill. A step answers with the handoff of its name, or with the one it names in its `handoff` field, whatever skill it runs; with neither, it answers with the default `{ summary }`, and `bernard sync` warns about it. A segment call's copy of a step keeps the name it has in the segment, so `review--code-review` answers with `code-review`. The core declares its handoffs in `@bernard/contracts`, one file each in `handoffs/`: `implement`, `validate`, `code-review`, `apply-review`, and `pull-request`, which declares by name the default handoff, `{ summary }`. The overlay's `handoffs` adds fields to a core handoff of the same name or declares its own (ADR-0010). Loading the config fails on a `handoff` naming an unknown handoff, and on an overlay handoff no step answers with. An interactive upstream step runs in the human's harness and names none.

The schemas carry the rules that one handoff can prove, such as a `contested` verdict requiring its proof (ADR-0019). The rules that span handoffs stay in the skills' text.

The runner writes the handoff to `handoff.json` in the step's `<step>-<attempt>/` directory of the ticket's record, and commits it with the record (ADR-0017). The skills never write it: they read the earlier ones there. They carry no JSON example either: the fields' meanings are in the schemas' `.describe()`, which the model reads in the schema it is constrained with, and each skill keeps only its rules. Run by hand, `code-review` prints its handoff.

An answer that does not match its schema is a crash, not a step result (ADR-0012): the run is retried up to `maxCrashes` and never logged as an attempt.

The schema is exported from Zod as draft-7 JSON Schema for both harnesses (Claude Code's `--json-schema` rejects the 2020-12 meta-schema):

- On Claude Code, the session runs with `--json-schema`.
- On Pi, which has no driver yet (ADR-0002, ADR-0013), a Bernard extension loaded with `pi -ne -e` registers a final-answer tool whose parameters are the JSON Schema. The tool returns `terminate: true` and sets `constrainedSampling: { type: 'json_schema', strict: 'prefer' }`. The answer is read from `tool_execution_start` in `pi --mode json`, then checked again with Zod. Pi's strict mode cannot constrain the verdicts' `oneOf`: there, Pi checks the tool's arguments and the model retries in the same session, which is still cheaper than a full rerun.

## Consequences

- Changing a skill can no longer change its handoff's format as a side effect: a field the next step relies on is enforced in the session.
- Handoffs carry no `schemaVersion` until a project outside this repo consumes the factory (ADR-0009).
- The reviewers' reports, written by subagents, stay files the skill checks, with their own schema.
