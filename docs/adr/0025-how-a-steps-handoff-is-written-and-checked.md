# How a step's handoff is written and checked

Accepted · 2026-10-22

## Context

ADR-0006 typed the handoffs, but left them in the skills' text: each skill wrote its own JSON file to its `handoffDir`, from an example in its instructions, and nothing checked it. Changing a skill could change the format of its handoff as a side effect, and break the next step of the chain without anyone noticing.

## Criteria

1. **The handoff's format is enforced**: changing a skill could change the format of its handoff as a side effect, and break the next step of the chain without anyone noticing.
2. **A mismatch caught in the session**: a mismatch found once the session is over costs a whole rerun.
3. **Each reader its part**: the orchestrator and the next steps read different things, and the outcome's fields are the same for every skill.
4. **The step sets the contract**: the next steps read what the step hands off, whatever skill it runs.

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

One answer constrained by the schema of the handoff the step names, with an `outcome` and a `handoff`. A step's session ends with one answer, with two keys for two readers: the `outcome` is what the orchestrator branches on and logs, the `handoff` is what the next steps read.

A handoff is a named schema, tied to no prompt: a step answers with the one of its name, or the one it names. The core declares its own, and a project adds fields to them or declares others.

The schemas carry the rules that one handoff can prove, such as a contested verdict requiring its proof (ADR-0019). The rules that span handoffs stay in the prompts' text.

The runner writes the handoff to the record of its ticket or feature, not the session, and the prompts carry no example of it: the schema describes its own fields.

An answer that does not match its schema is a crash, not a step result (ADR-0012). The same schema serves every harness that has a driver, constraining the answer in the session where the harness can, and checking it once given.

## Consequences

- Changing a prompt can no longer change its handoff's format as a side effect: a field the next step relies on is enforced.
- Handoffs carry no schema version until a project outside this repo consumes the factory (ADR-0009).
- The reviewers' reports, written by subagents, stay files the session reads.
