---
name: idr
description: Write or update an implementation decision record in docs/idr/, the rules of how the factory is built today, by subject. Use it whenever a change alters such a rule, and after writing an ADR.
---

An IDR is `docs/idr/<subject>.md`, written from `{{harness.skillsDir}}/idr/template.md`: the rules one subject of the factory follows today. It is the only statement of those rules: code is reviewed against it, and an ADR is read for the reasons.

## What it holds

- **How the factory is built**: the layout of a record, the states of a machine, what a port offers, the shape of a request or a handoff, an exit code, a timeout, a name.
- **Not what a project configures**: a config field, a command and its flags as a project uses them stay in the guides of `docs/`. Link to the guide; never repeat it.
- **Not a definition**: a term is defined in `docs/glossary/`. Use it as it is.
- **Not a reason**: the reason is in the ADR. Cite it after the rule it explains, `(ADR-NNNN)`, and say no more of it.

## How it is written

- **Today's rules, in the present tense.** No history: no "now", "no longer", "previously", "amended", no date and no ticket number. Git holds what it said before.
- **Rewritten in place.** A change that alters a rule rewrites the sentence that states it, in the same change as the code. An IDR is never marked amended or superseded.
- **One subject per file**, the one a reader would look for: a new rule goes in the IDR that covers its subject, and a new file only when none does.
- **True of the code.** Check each rule you write or touch against the code, and name the file that holds it under _Where it lives_. A rule the code does not follow is a bug of one of the two: fix it, or flag it.
- **Read in a skim**: rules as lists and tables, no paragraph over three lines, at most 300 lines, which `pnpm check:docs` enforces. A longer one covers two subjects.

## When

- **After an ADR**: update each IDR whose rules the decision changes, and cite the ADR.
- **With any change** that alters a rule an IDR states, ADR or not: most changes that touch an IDR need no ADR.
- **Before judging code**: read the IDR of the subject the code touches.
