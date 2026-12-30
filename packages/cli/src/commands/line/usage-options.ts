import type { ParseArgsOptionsConfig } from 'node:util'

export const OPTIONS_CONFIG = {
  check: { type: 'boolean', default: false },
  checked: { type: 'boolean', default: false },
  allow: { type: 'string', multiple: true },
  answer: { type: 'string', multiple: true },
  keep: { type: 'boolean', default: false },
  approve: { type: 'boolean', default: false },
  cwd: { type: 'string', short: 'C' },
  default: { type: 'boolean', default: false },
  'failed-log': { type: 'string' },
  merged: { type: 'boolean', default: false },
  feature: { type: 'string', multiple: true },
  foreground: { type: 'boolean', default: false },
  forward: { type: 'string', multiple: true },
  help: { type: 'boolean', short: 'h', default: false },
  hook: { type: 'boolean', default: false },
  out: { type: 'string', short: 'o' },
  pipeline: { type: 'string', short: 'p' },
  port: { type: 'string' },
  fresh: { type: 'boolean', default: false },
  handoffs: { type: 'boolean', default: false },
  harness: { type: 'string' },
  forge: { type: 'string' },
  model: { type: 'string', short: 'm' },
  name: { type: 'string' },
  'request-changes': { type: 'string' },
  reason: { type: 'string' },
  retry: { type: 'boolean', default: false },
  from: { type: 'string' },
  to: { type: 'string' },
  ticket: { type: 'string', short: 't' },
  step: { type: 'string', multiple: true },
  by: { type: 'string' },
  format: { type: 'string' },
  output: { type: 'string' },
  'upstream-done': { type: 'boolean', default: false },
  'restart-attached': { type: 'boolean', default: false },
  version: { type: 'boolean', short: 'v', default: false },
  yes: { type: 'boolean', short: 'y', default: false },
} as const satisfies ParseArgsOptionsConfig

export interface Option {
  value?: string
  text: string
  perCommand?: Record<string, string>
  perCommandValue?: Record<string, string>
}

export const OPTIONS = {
  harness: { value: '<claude-code|pi|copilot>', text: "The harness the project's agents run on." },
  forge: { value: '<github|gitlab|azure-devops>', text: "The project's forge: its starter overlay is written." },
  name: { value: '<project>', text: "The project's name." },
  check: {
    text: 'Compare instead of writing; exit 1 if anything is out of date.',
    perCommand: {
      pipeline: 'With --out, compare the page with that file instead of writing it; exit 1 if it is out of date.',
    },
  },
  hook: {
    text: "Read Claude Code's PostToolUse payload on stdin, and sync only when the file it edited is in .factory/, outside node_modules/ and the lock. Exit 2 when the sync fails, so that the session reads why.",
  },
  cwd: { value: '<project>', text: 'Project root (default: current directory).' },
  pipeline: {
    value: '<name>',
    text: "The project's pipeline to run the feature through, or to draw. Without it, run uses defaultPipeline; when the project sets none, it is picked at a terminal, and run fails listing the declared pipelines without one.",
    perCommand: { pipeline: "The project's pipeline to draw, instead of each one." },
  },
  default: { text: "Draw the core's default pipeline instead of the project's." },
  out: { value: '<file>', text: 'Write the pipeline page to this file instead of stdout.' },
  fresh: {
    text: "Reset the feature's branches to the base, records included, then run it from the start. With --ticket, reset that ticket only, and the started tickets that depend on it, each to its base branch, then carry the feature on from its records, as resume does: the records keep the earlier attempts. Asks first when other tickets reset with it (-y goes without asking), and is refused while another process runs the feature.",
  },
  model: { value: '<model>', text: "The model of every step's session, over the steps' tiers." },
  'upstream-done': {
    text: 'Record that a human finished the interactive upstream step the feature waits at, in their harness.',
  },
  handoffs: { text: "Print each step's handoff under its result line." },
  yes: {
    text: 'Push the reference template over a missing or mismatched Coder template without asking.',
  },
  foreground: {
    text: "Drive the run in this process and terminal, instead of in the feature's run session: the run session's own process runs with it.",
  },
  forward: {
    value: '<NAME>',
    text: "Forward that variable's value from this environment into the run session, where it wins over the working copy's own; repeat it for each variable. The credentials of the harness's login at this terminal are forwarded on their own, into the checkout's run session or the workspace's.",
  },
  checked: {
    text: "Skip the checks of the tracker's workflow, the credentials and the runner's setup: the run session's process gets it, the run having made them just before.",
  },
  'restart-attached': {
    text: 'Run again, attached, a step a stopped run left under a supervisor this machine no longer has, such as tmux once uninstalled: bernard can neither follow nor stop it, so if it still runs, both write the working copy. Without it, resume asks at a terminal, and refuses elsewhere.',
  },
  ticket: {
    value: '<id>',
    text: 'The ticket the event or the block goes to, or that run --fresh starts afresh; without it, the feature.',
    perCommand: {
      run: 'The ticket that --fresh starts afresh; without it, the feature.',
      resume: 'The ticket the event goes to; without it, the feature.',
      block: 'The ticket the block goes to; without it, the feature.',
    },
  },
  approve: { text: 'Approve the gate the feature or the ticket waits at.' },
  'request-changes': { value: '<feedback>', text: "Send the gate's change request back, with the feedback." },
  merged: {
    text: 'Record that the team merged the pull request the feature or the ticket waits at: its gate passes, and a ticket counts as merged for its dependents.',
  },
  retry: { text: 'Run again a step parked failed or blocked, or a ticket out of failures.' },
  from: {
    value: '<step>',
    perCommandValue: { 'interventions export': '<day>' },
    perCommand: {
      'interventions export': 'Keep the features started on that day, YYYY-MM-DD, or later.',
    },
    text: 'With --retry and --ticket: run the parked ticket from that step of its graph instead, in the same branch and working tree. A skill, command or parallel step only. The failure budgets of the parked step and of that step are refilled, and that step receives the latest failure routed to it, if any.',
  },
  allow: {
    value: '<path>',
    text: "Allow the ticket's steps to write that path (a glob), then run the parked step again, as --retry does: needs --ticket, repeat it for each path. The files an out-of-scope-write restored are put back first, from the patch kept in the step's record folder; refused, with nothing recorded, when they cannot be put back.",
  },
  answer: {
    value: '<decisionId>=<text>',
    text: 'Answer one decision of the step waiting on its decisions, where you choose otherwise; repeat it until each one is answered. The step runs again with the answers.',
  },
  keep: {
    text: 'Keep every choice of the step waiting on its decisions: the step goes on by its own result, without running again.',
  },
  reason: { value: '<why>', text: 'Why the block parks the ticket or the feature; required, not blank.' },
  port: { value: '<port>', text: 'The port the viewer listens on, on localhost.' },
  feature: {
    value: '<slug|tracker key>',
    text: 'Keep that feature, by its slug or its tracker key; repeat it for each feature.',
  },
  to: { value: '<day>', text: 'Keep the features started on that day, YYYY-MM-DD, or earlier.' },
  step: { value: '<id>', text: 'Count the interventions at that step only; repeat it for each step.' },
  by: { value: '<week|month>', text: 'The period of the trend, month by default.' },
  format: { value: '<csv|html>', text: 'csv, by default, or html: one static page, with no script.' },
  output: { value: '<file>', text: 'Write the export to that file instead of stdout.' },
  'failed-log': {
    value: '<link>',
    text: 'Print the log of the failed check at that link, or the link when the forge cannot serve it.',
  },
  help: { text: "Print this command's guide." },
  version: { text: "Print bernard's version." },
} as const satisfies Record<keyof typeof OPTIONS_CONFIG, Option>

export type OptionName = keyof typeof OPTIONS
