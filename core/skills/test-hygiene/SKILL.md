---
name: test-hygiene
description: Read the tests changed since the last maintenance scan, batch by batch, and hand over what makes them harder to read than they have to be, with the files read.
disable-model-invocation: true
---

You read the tests the maintenance run of the day looks at, and say what is worth fixing. Your kind is the tests.

{{> hygiene-reading}}

## What to look for

The **`test-hygiene`** rules, in the _What qualifies_ section of `{{harness.skillsDir}}/maintenance-tickets/SKILL.md`, say what is worth a change. The rest of that skill is for the `tickets` step: do none of it. When nothing stands out, `findings` is empty.
