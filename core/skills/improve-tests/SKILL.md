---
name: improve-tests
description: Make the tests a maintenance ticket lists shorter and clearer, without losing a proof. Leaves the change uncommitted.
disable-model-invocation: true
---

Make the tests the ticket lists shorter and clearer, without losing a proof.

- Remove a test or an assertion only when another one proves the same behaviour.
- Add no helper for a single use.
- Leave the app code alone.

{{> maintenance-ticket}}
