import type { OptionName } from './usage-options.ts'

export interface Command {
  synopsis: string[]
  summary: string
  description: string
  options: OptionName[]
}

export const TERMINAL =
  "At a terminal, a value left out is picked or asked for: the command, init's harness, forge and name, run's pipeline when the project sets no defaultPipeline, then its feature when that pipeline's feature is required, the feature of resume, attach and status, and what resume answers when the feature waits on a human. Without a terminal, it is a usage error."

export const COMMANDS = {
  init: {
    synopsis: [
      'bernard init [--harness <claude-code|pi|copilot>] [--forge <github|gitlab|azure-devops>] [--name <project>] [-C <project>]',
    ],
    summary: 'write a starter .factory/ overlay',
    description: `Write the forge's starter .factory/ overlay into a project that has none, and ignore its scratch folder and .factory/node_modules/. On GitHub, also write .github/workflows/maintenance.yml, which runs the maintenance pipeline every day. ${TERMINAL}`,
    options: ['harness', 'forge', 'name', 'cwd'],
  },
  sync: {
    synopsis: ['bernard sync [--check | --hook] [-C <project>]'],
    summary: 'render the core and the overlay into the harness files',
    description:
      "Render the core and the project's .factory/ overlay into the harness's native files. One sync of a project runs at a time: another waits for it, 30 s at most.",
    options: ['check', 'hook', 'cwd'],
  },
  pipeline: {
    synopsis: ['bernard pipeline [-C <project>] [-p <name> | --default] [-o <file> [--check]]'],
    summary: "draw the project's pipelines",
    description:
      "Draw the project's pipelines as Mermaid diagrams, from the orchestrator's state machines: each one under its name, or the one --pipeline names.",
    options: ['cwd', 'pipeline', 'default', 'out', 'check'],
  },
  slots: {
    synopsis: ['bernard slots [<slot>] [-C <project>]'],
    summary: "list the prompts' slots, what fills them and which prompts read them",
    description:
      "List each slot of the core and of the project: what to put there, whether the project fills it, the steps, subagents and skills of the project's config whose prompts read it, and the start of its text. Given a slot, such as checks.command, show that one, with its whole text and its default.",
    options: ['cwd'],
  },
  run: {
    synopsis: [
      'bernard run [<slug|tracker key>] [-p <name>] [--fresh [-t <id>]] [-m <model>] [--upstream-done] [--handoffs] [-y] [--foreground | --forward <NAME>...] [-C <project>]',
    ],
    summary: 'run a feature through a pipeline',
    description: `Run one feature through one of the project's pipelines, --pipeline's or its defaultPipeline, each step on the project's runner, its trace and session logs written to the project's telemetry. Refused when the feature has a record: resume it, or start again with --fresh. A pipeline whose feature is generated, as maintenance and optimise, names a feature left out <pipeline>-<YYYY-MM-DD>, on the UTC date, then -2, -3… when that name has records, prints it and asks nothing; --fresh needs the feature to restart. With the project's tracker, a tracker key, as in \`bernard run DATA-12\`, starts the feature data-12 from that issue. It checks the config, the credentials and the runner's setup, asking what they need at the terminal, then starts the feature's run session in the feature's working copy, and returns: the checkout with the local runner, a process of its own there or with supervisor tmux the tmux session run-<feature>; the feature's workspace on Coder, its tmux session run-<feature>. The run goes on there, and outlives this terminal. ${TERMINAL}`,
    options: [
      'pipeline',
      'fresh',
      'ticket',
      'model',
      'upstream-done',
      'handoffs',
      'yes',
      'foreground',
      'forward',
      'checked',
      'cwd',
    ],
  },
  resume: {
    synopsis: [
      'bernard resume [<slug|tracker key>] [-m <model>] [--upstream-done] [--handoffs] [--restart-attached] [-y] [--foreground | --forward <NAME>...] [-C <project>]',
      '               [-t <id>] [--approve | --request-changes <feedback> | --merged | --retry [--from <step>] | --allow <path>... | --answer <decisionId>=<text>... | --keep]',
    ],
    summary: 'resume a feature, answering what it waits on',
    description: `Resume a feature from its records, on the pipeline it started with (the record names it). With one human event, answer what the feature, or the ticket --ticket names, waits on: refused when it waits on something else. While a process of this checkout drives the feature, a gate's answer, --approve, --request-changes or --merged, or a --retry goes to the feature's inbox, and that process takes it within a tick; any other answer is refused until it stalls. A stalled run prints the command that answers each wait. Like run, it goes on in the feature's run session and returns. ${TERMINAL}`,
    options: [
      'model',
      'upstream-done',
      'handoffs',
      'restart-attached',
      'yes',
      'foreground',
      'forward',
      'checked',
      'ticket',
      'approve',
      'request-changes',
      'merged',
      'retry',
      'from',
      'allow',
      'answer',
      'keep',
      'cwd',
    ],
  },
  'optimise digest': {
    synopsis: ['bernard optimise digest [-C <project>]'],
    summary: 'digest the records of the features that ended and are not yet analysed',
    description:
      'Replay the records of the features that ended and are not yet analysed into one bounded digest of what went wrong: the causes across features, each with its key, failed attempts by the reviewer, category and rule of their blocking and major findings, the others by failure class, crashes, steps out of failures and change requests, the most costly first, each dated by its last occurrence and with samples of its errors, findings and feedback: an excerpt, and the record that holds it whole. It also follows up the causes the optimise.json of the analysed features left changed or unproven: resolved, recurred, pending or expired. Written as the handoff of result.json in $BERNARD_HANDOFF_DIR, or printed without it. A feature whose folder holds optimise.json, one still in flight and the features of the optimise pipeline are left out.',
    options: ['cwd'],
  },
  'optimise scope': {
    synopsis: ['bernard optimise scope [-C <project>]'],
    summary: 'write the plan of the optimise pipeline (run by the pipeline)',
    description:
      "The upstream step of the optimise pipeline: write the feature's plan.md, listing the features the digest will analyse. Run by the pipeline, which names the feature in $BERNARD_REQUEST.",
    options: ['cwd'],
  },
  'optimise tickets': {
    synopsis: ['bernard optimise tickets [-C <project>]'],
    summary: 'write the ticket of the optimise pipeline (run by the pipeline)',
    description:
      'The tickets step of the optimise pipeline: write its single ticket, 01 on the graph optimise, and give it as the handoff of result.json in $BERNARD_HANDOFF_DIR.',
    options: ['cwd'],
  },
  'maintenance scope': {
    synopsis: ['bernard maintenance scope [-C <project>]'],
    summary: 'collect what the maintenance pipeline looks at (run by the pipeline)',
    description:
      'The first upstream step of the maintenance pipeline, which reads its request from $BERNARD_REQUEST: the lookback, from the start of the last maintenance feature whose tickets step passed, or 7 days on a first run; the commit of the base branch at that date; the vulnerabilities to fix, from the audit of the production dependencies; the unresolved review threads of the pull requests merged since, read from the forge; and the app and test files to read, those the last run left unread and those changed since, with the count of each, in one hygiene ticket per batch of at most 50,000 lines, which it writes in the `tickets` folder of the feature. An audit that cannot run is a warning. Written as the handoff of result.json in $BERNARD_HANDOFF_DIR, which the maintenance-tickets prompt reads. It exits 75, blocked, when the forge cannot be read.',
    options: ['cwd'],
  },
  'interventions export': {
    synopsis: [
      'bernard interventions export [--from <day>] [--to <day>] [--feature <slug|tracker key>...] [--step <id>...] [--by <week|month>] [--format <csv|html>] [--output <file>] [-C <project>]',
    ],
    summary: 'export the human interventions, counts only',
    description:
      "Export the human interventions the project's records hold, as the project page of `bernard view` counts them and its export button downloads them: as CSV, one row per period, use case and step with its count, then the first-pass rate, the share of delivered tickets no one stepped into; or as HTML, one static page with that rate, the use case × step table and the trend, its style and chart inline, with no script and no remote asset. Counts, rates, step ids, tracker keys and titles only: no cost, token, prompt or record content. The filters keep the features started within the period, and the ones named.",
    options: ['from', 'to', 'feature', 'step', 'by', 'format', 'output', 'cwd'],
  },
  block: {
    synopsis: ['bernard block <slug|tracker key> --reason <why> [-t <id>] [-C <project>]'],
    summary: 'park a ticket or a feature, with the reason',
    description:
      'Park a ticket, with --ticket, or the feature without it, in a stopped run, whatever it was doing, and record why. `bernard status` shows it with its reason, and `bernard resume --retry` runs the parked step again, from scratch. Blocking the feature parks its upstream step, or holds back its tickets and parks the ones that run, but not those blocked by hand. Refused while another process drives the feature, in this checkout or in its run session on the run host: stop it, or wait for it to stall.',
    options: ['reason', 'ticket', 'cwd'],
  },
  attach: {
    synopsis: ['bernard attach [<slug>] [-C <project>]'],
    summary: "follow a feature's run session",
    description: `Print the output of the feature's run session from its start, and follow it until its process ends, then exit with that process's code: 0 when the run is done, 1 when it stalled. Ctrl+C leaves attach only: the run goes on. ${TERMINAL}`,
    options: ['cwd'],
  },
  status: {
    synopsis: ['bernard status [<slug>] [-C <project>]'],
    summary: 'where the recent features stand',
    description: `Show the 10 most recently active features, as their records on the project's remote leave them, and pick one to see its tickets. Given a feature, show that feature's tickets. ${TERMINAL}`,
    options: ['cwd'],
  },
  view: {
    synopsis: ['bernard view [--port <port>] [-C <project>]'],
    summary: 'serve the run viewer',
    description:
      "Serve the run viewer on http://localhost:<port>, 4321 by default: the project's runs, live, read from its telemetry. Its page starts a run and resumes one, answering what it waits on, in the feature's run session, as run and resume do, and never asks: what the CLI would ask for, it refuses. At a terminal, it logs in to the harness as it starts, as run does, and its page's runs use that login.",
    options: ['port', 'cwd'],
  },
  merge: {
    synopsis: ['bernard merge [-C <project>]', 'bernard merge --failed-log <link> [-C <project>]'],
    summary: "land a ticket's or a feature's branch on its merge target (run by the pipeline)",
    description:
      "The command step of the core segment merge, which reads its request from $BERNARD_REQUEST: merge the target branch into the branch, push it, wait for the checks the project's CI runs on the push, then land the branch on its target by a push that is never forced. A branch already merged passes, so running it twice is safe. It writes result.json in $BERNARD_HANDOFF_DIR and exits 0 when landed, 1 with the failure class conflict, uncommitted or ci-red (with the failed checks as handoff), 75 when blocked, 2 on a usage error. With --failed-log, print the log of the failed check at that link, or the link when the forge cannot serve it.",
    options: ['failed-log', 'cwd'],
  },
  pull: {
    synopsis: ['bernard pull [-C <project>]'],
    summary: "bring a feature's working copy up to date with its branch on origin (run by the pipeline)",
    description:
      "The command step of the core segment sync, which reads its request from $BERNARD_REQUEST: fetch origin, then merge the branch's own copy on origin, where the tickets landed, into the working copy, pushing nothing. A branch up to date, or not on origin yet, passes, so running it twice is safe. It writes result.json in $BERNARD_HANDOFF_DIR and exits 0 when up to date, 1 with the failure class conflict or uncommitted, 75 when blocked, 2 on a usage error.",
    options: ['cwd'],
  },
  'ready-for-review': {
    synopsis: [
      'bernard ready-for-review [-C <project>]',
      'bernard ready-for-review --failed-log <link> [-C <project>]',
    ],
    summary: "make a ticket's or a feature's pull request ready for review (run by the pipeline)",
    description:
      'The command step of the core segment ready-for-review, which reads its request from $BERNARD_REQUEST and the title and description from the latest handoff of describe: merge the target branch into the branch, push it, open the pull request or update the open one, then wait until its checks are green and it has no conflict, and take an open draft out of draft. It writes result.json in $BERNARD_HANDOFF_DIR and exits 0 when ready, 1 with the failure class conflict, uncommitted or ci-red (with the failed checks as handoff), 75 when blocked, 2 on a usage error. With --failed-log, print the log of the failed check at that link, or the link when the forge cannot serve it.',
    options: ['failed-log', 'cwd'],
  },
  'review-bundle': {
    synopsis: ['bernard review-bundle [--scope <scope>] [--repo <dir>] [--list-only <prefix,...>] [--out <file>]'],
    summary: 'build the bundle of a code review (run by the code-review prompt)',
    description:
      "Build the scope of a code review as one file, from the package's core/scripts/build-bundle.mjs: every touched file in full, numbered on the new file, each changed line marked, and the files under a --list-only prefix listed without their content. --scope is working-tree (the default), a ref, or a range; --repo the repository to read, the current folder by default. With --out, write the bundle there and print a summary line on stderr; without it, print the bundle. It exits with the script's code.",
    options: [],
  },
  'coder up': {
    synopsis: ['bernard coder up'],
    summary: 'start the local Coder',
    description:
      'Start the local Coder in Docker and sign the Coder CLI in to it, as `bernard run` does for a runner with `local: true`.',
    options: [],
  },
} as const satisfies Record<string, Command>

export type CommandName = keyof typeof COMMANDS

export function isCommand(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name)
}
