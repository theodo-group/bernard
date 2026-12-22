---
name: audit
description: Audit the app against the feature's question, and leave what it found in the handoff. Lands nothing.
disable-model-invocation: true
---

The feature is a question about the app, not a change: read it, then answer it from the code, such as which routes skip the validation of their input. Change no file, commit nothing: this pipeline lands no code (ADR-0056), and the `report` step after the gate's approval says what you found.

Put the question, what you read and your findings in the summary of your handoff, in a few lines.

`passed` once the question is answered.
