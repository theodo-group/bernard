import type { SlotPath, SlotValue } from '#contracts/prompt/slots.ts'

// Warning: an editor shows these comments in a project, on the slots it fills. They must stay on a written type: an
// inferred one loses its comments in the package's declarations.
export type CoreSlots = {
  checks: {
    /** The command that runs your checks. */
    command: SlotValue
  }
  context: {
    /** The documents that hold your standards, ADRs and glossary. */
    sources: SlotValue
  }
  feature: {
    /** Which documents a feature has, where, and which parts to read. */
    documents: SlotValue
    /** The line of the feature's pull request that closes its issue when it merges, such as `Closes #<feature>`. */
    closes: SlotValue
  }
  forge: {
    /** How your forge shows an image in a pull request's description, and where it cuts one. */
    description: SlotValue
  }
  ticket: {
    /** Where a ticket's file lives, and where it states its goal, scope and acceptance criteria. */
    format: SlotValue
    /** When `tickets` splits a feature into several tickets. */
    sizing: SlotValue
  }
  tickets: {
    /** What `tickets` reads before it splits the feature. */
    documents: SlotValue
  }
  tests: {
    /** How `implement` and `apply-review` write a test. */
    writing: SlotValue
  }
  review: {
    /** What the three reviewers share: their scope, the proof of a finding, its severity and their report. */
    contract: SlotValue
    /** A table of the defect families a tool guarantees, so the reviewers leave them to it. */
    detectors: SlotValue
    /** The trees your project generates from a source it commits, comma-separated: the review bundle lists them without content. */
    generated: SlotValue
    quality: {
      /** What the quality reviewer checks: shape, letter and names. */
      criteria: SlotValue
    }
    'security-bugs': {
      /** What the security, bug and performance reviewer checks and hunts. */
      criteria: SlotValue
    }
    tests: {
      /** What the test reviewer judges. */
      criteria: SlotValue
    }
  }
  /** Which decisions every agent step logs in its outcome, and which it takes without logging them. */
  decisionThreshold: SlotValue
  maintenance: {
    /** The steps a session follows to deliver a maintenance ticket. */
    ticket: SlotValue
  }
  hygiene: {
    /** How the hygiene steps read the files of their list, and what they hand off. */
    reading: SlotValue
    rules: {
      /** What is worth a change in the app code. */
      app: SlotValue
      /** What is worth a change in the tests. */
      tests: SlotValue
    }
  }
}

// Warning: the same texts as the comments above and the rows of docs/overlay/prompts.md: a test fails when they differ.
export const CORE_SLOT_DESCRIPTIONS: Record<SlotPath<CoreSlots>, string> = {
  'checks.command': 'The command that runs your checks.',
  'context.sources': 'The documents that hold your standards, ADRs and glossary.',
  'feature.documents': 'Which documents a feature has, where, and which parts to read.',
  'feature.closes':
    "The line of the feature's pull request that closes its issue when it merges, such as `Closes #<feature>`.",
  'forge.description': "How your forge shows an image in a pull request's description, and where it cuts one.",
  'ticket.format': "Where a ticket's file lives, and where it states its goal, scope and acceptance criteria.",
  'ticket.sizing': 'When `tickets` splits a feature into several tickets.',
  'tickets.documents': 'What `tickets` reads before it splits the feature.',
  'tests.writing': 'How `implement` and `apply-review` write a test.',
  'review.contract':
    'What the three reviewers share: their scope, the proof of a finding, its severity and their report.',
  'review.detectors': 'A table of the defect families a tool guarantees, so the reviewers leave them to it.',
  'review.generated':
    'The trees your project generates from a source it commits, comma-separated: the review bundle lists them without content.',
  'review.quality.criteria': 'What the quality reviewer checks: shape, letter and names.',
  'review.security-bugs.criteria': 'What the security, bug and performance reviewer checks and hunts.',
  'review.tests.criteria': 'What the test reviewer judges.',
  decisionThreshold: 'Which decisions every agent step logs in its outcome, and which it takes without logging them.',
  'maintenance.ticket': 'The steps a session follows to deliver a maintenance ticket.',
  'hygiene.reading': 'How the hygiene steps read the files of their list, and what they hand off.',
  'hygiene.rules.app': 'What is worth a change in the app code.',
  'hygiene.rules.tests': 'What is worth a change in the tests.',
}
