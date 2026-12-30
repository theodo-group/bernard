import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'

// A fake `claude`: a step session, the one given `--json-schema`, reads its step and ticket from the request in its
// `--append-system-prompt`, and is named by its step: the step id, or the part of it after the last `--` for a step a
// segment call expanded. It logs its step and ticket, and answers from the files of FAKE_DIR. A session whose
// `hang/<step>-<ticket>` file exists starts, then waits until `release` removes it, as a long session. A session
// answers `blocked` while its `blocked/<step>` file exists, with the error that file holds as JSON, or `failed` with the class `failed/<step>` holds, and copies `writes/<step>/` then `writes/<step>-<ticket>/`
// into its working copy first, then removes the paths `removes/<step>` lists, and commits when its `commits/<step>` file
// exists. A session whose request carries a reviewer's feedback appends it to `feedback/<step>-<ticket>`.
// A session whose `silent/<step>-<ticket>` file exists takes it, then writes nothing and never ends. Each session
// writes its process id to `pids/<step>-<ticket>`. A session answers the handoff `handoffs/<step>.json` when it exists,
// and copies the `handoff.json` of its request's `ticketsHandoffDir` to `read/<step>-<ticket>.json`. It keeps the
// prompt it was given after `--` in `prompts/<step>-<ticket>`, its request in `requests/<step>-<ticket>`, and its
// `--agents`, inline or the file they name, in `agents/<step>-<ticket>.json`. A session takes the decisions of
// `decisions/<step>.json` once, and returns them. It keeps the Claude Code and Vertex variables of its environment in
// `env/<step>-<ticket>`.
const script = (dir: string) => `#!/bin/sh
FAKE_DIR='${dir}'
is_step=
system=
agents=
prompt=
prev=
for arg in "$@"; do
  if [ "$prev" = --append-system-prompt ]; then system=$arg; fi
  if [ "$prev" = --agents ]; then agents=$arg; fi
  if [ "$prev" = -- ]; then prompt=$arg; fi
  if [ "$arg" = --json-schema ]; then is_step=1; fi
  prev=$arg
done
[ -n "$is_step" ] || exit 0
field() { printf '%s' "$system" | grep -o "\\"$1\\": \\"[^\\"]*\\"" | head -1 | cut -d'"' -f4; }
step_id=$(field step)
step="\${step_id##*--}"
ticket=$(field ticket)
echo "$step \${ticket:--}" >> "$FAKE_DIR/sessions"
mkdir -p "$FAKE_DIR/env" && env | grep -E '^(CLAUDE_CODE_|ANTHROPIC_|CLOUD_ML_REGION=|VERTEX_REGION_|GOOGLE_APPLICATION_CREDENTIALS=)' | sort > "$FAKE_DIR/env/$step-\${ticket:--}"
mkdir -p "$FAKE_DIR/pids" && echo $$ >> "$FAKE_DIR/pids/$step-\${ticket:--}"
mkdir -p "$FAKE_DIR/prompts" && printf '%s' "$prompt" > "$FAKE_DIR/prompts/$step-\${ticket:--}"
mkdir -p "$FAKE_DIR/requests" && printf '%s' "$system" > "$FAKE_DIR/requests/$step-\${ticket:--}"
if [ -f "$agents" ]; then agents=$(cat "$agents"); fi
if [ -n "$agents" ]; then mkdir -p "$FAKE_DIR/agents" && printf '%s' "$agents" > "$FAKE_DIR/agents/$step-\${ticket:--}.json"; fi
tickets_dir=$(field ticketsHandoffDir)
if [ -n "$tickets_dir" ]; then mkdir -p "$FAKE_DIR/read" && cp "$tickets_dir/handoff.json" "$FAKE_DIR/read/$step-$ticket.json"; fi
if [ -d "$FAKE_DIR/writes/$step" ]; then cp -R "$FAKE_DIR/writes/$step/." .; fi
if [ -d "$FAKE_DIR/writes/$step-\${ticket:--}" ]; then cp -R "$FAKE_DIR/writes/$step-\${ticket:--}/." .; fi
if [ -e "$FAKE_DIR/removes/$step" ]; then while read -r path; do rm -f "$path"; done < "$FAKE_DIR/removes/$step"; fi
feedback=$(field feedback)
if [ -n "$feedback" ]; then mkdir -p "$FAKE_DIR/feedback" && echo "$feedback" >> "$FAKE_DIR/feedback/$step-\${ticket:--}"; fi
if [ -e "$FAKE_DIR/commits/$step" ]; then git add -A && git commit -q -m "chore: $step \${ticket:-feature}"; fi
idle() { ${OUTLIVES_THE_TEST} & child=$!; trap 'kill $child 2>/dev/null; exit 143' TERM; wait $child; exit 0; }
trap 'exit 143' TERM
while [ -e "$FAKE_DIR/hang/$step-\${ticket:--}" ]; do sleep 0.2; done
if [ -e "$FAKE_DIR/silent/$step-\${ticket:--}" ]; then rm "$FAKE_DIR/silent/$step-\${ticket:--}"; idle; fi
decisions='[]'
if [ -e "$FAKE_DIR/decisions/$step.json" ]; then decisions=$(cat "$FAKE_DIR/decisions/$step.json"); rm "$FAKE_DIR/decisions/$step.json"; fi
outcome='{"result":"passed","decisions":'"$decisions"'}'
if [ "$step" = tickets ]; then
  outcome='{"result":"passed","decisions":[],"tickets":'"$(cat "$FAKE_DIR/tickets.json")"'}'
fi
if [ -e "$FAKE_DIR/blocked/$step" ]; then
  outcome='{"result":"blocked","error":'"$(cat "$FAKE_DIR/blocked/$step")"',"decisions":[]}'
fi
if [ -e "$FAKE_DIR/failed/$step" ]; then
  outcome='{"result":"failed","failureClass":"'"$(cat "$FAKE_DIR/failed/$step")"'","error":"stuck","decisions":[]}'
fi
handoff='{"summary":"done"}'
if [ "$step" = describe ]; then
  handoff='{"summary":"done","description":{"kind":"feature","featureTitle":"feat: it","featureSection":"It."}}'
  if [ -n "$ticket" ]; then handoff='{"summary":"done","description":{"kind":"ticket","title":"feat: it","body":"It."}}'; fi
fi
if [ -e "$FAKE_DIR/handoffs/$step.json" ]; then handoff=$(cat "$FAKE_DIR/handoffs/$step.json"); fi
printf '{"type":"result","is_error":false,"structured_output":{"outcome":%s,"handoff":%s}}\\n' "$outcome" "$handoff"
`

export interface FakeTicket {
  id: string
  title?: string
  dependsOn?: string[]
  graph?: string
}

export interface FakeClaude {
  bin: string
  answerTickets: (...tickets: FakeTicket[]) => void
  hang: (step: string, ticket?: string) => void
  silence: (step: string, ticket?: string) => void
  release: (step: string, ticket?: string) => void
  block: (step: string, error?: string) => void
  unblock: (step: string) => void
  fail: (step: string, failureClass: string) => void
  write: (step: string, file: { path: string; content: string; ticket?: string }) => void
  remove: (step: string, path: string) => void
  commit: (step: string) => void
  handOff: (step: string, handoff: Record<string, unknown>) => void
  decide: (step: string, decisions: Record<string, unknown>[]) => void
  ticketsHandoffRead: (step: string, ticket: string) => string | undefined
  sessions: () => string[]
  feedback: (step: string, ticket?: string) => string[]
  started: (step: string, ticket?: string) => number
  pids: (step: string, ticket?: string) => number[]
  prompt: (step: string, ticket?: string) => string | undefined
  request: (step: string, ticket?: string) => string | undefined
  agents: (step: string, ticket?: string) => Record<string, unknown> | undefined
  /** The Claude Code and Vertex variables the session got, as `NAME=value` lines. */
  variables: (step: string, ticket?: string) => string[]
}

export function fakeClaude(dir: string): FakeClaude {
  const bin = join(dir, 'bin')
  const control = (...path: string[]) => join(dir, ...path)
  const touch = (path: string) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '')
  }
  const session = (step: string, ticket = '-') => `${step} ${ticket}`
  const sessions = () =>
    existsSync(control('sessions')) ? readFileSync(control('sessions'), 'utf8').trim().split('\n') : []
  const answerTickets = (...tickets: FakeTicket[]) =>
    writeFileSync(
      control('tickets.json'),
      JSON.stringify(
        tickets.map(({ id, title = `Ticket ${id}`, dependsOn = [], graph }) => ({
          id,
          title,
          dependsOn,
          ...(graph !== undefined && { graph }),
        })),
      ),
    )
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'claude'), script(dir))
  chmodSync(join(bin, 'claude'), 0o755)
  answerTickets({ id: '01' })
  return {
    bin,
    answerTickets,
    hang: (step, ticket = '-') => touch(control('hang', `${step}-${ticket}`)),
    silence: (step, ticket = '-') => touch(control('silent', `${step}-${ticket}`)),
    release: (step, ticket = '-') => rmSync(control('hang', `${step}-${ticket}`)),
    block: (step, error = 'stuck') => {
      mkdirSync(control('blocked'), { recursive: true })
      writeFileSync(control('blocked', step), JSON.stringify(error))
    },
    unblock: (step) => rmSync(control('blocked', step)),
    fail: (step, failureClass) => {
      mkdirSync(control('failed'), { recursive: true })
      writeFileSync(control('failed', step), failureClass)
    },
    write: (step, { path, content, ticket }) => {
      const target = control('writes', ticket === undefined ? step : `${step}-${ticket}`, path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
    },
    remove: (step, path) => {
      rmSync(control('writes', step, path), { force: true })
      mkdirSync(control('removes'), { recursive: true })
      appendFileSync(control('removes', step), `${path}\n`)
    },
    commit: (step) => touch(control('commits', step)),
    handOff: (step, handoff) => {
      mkdirSync(control('handoffs'), { recursive: true })
      writeFileSync(control('handoffs', `${step}.json`), JSON.stringify(handoff))
    },
    decide: (step, decisions) => {
      mkdirSync(control('decisions'), { recursive: true })
      writeFileSync(control('decisions', `${step}.json`), JSON.stringify(decisions))
    },
    ticketsHandoffRead: (step, ticket) => {
      const file = control('read', `${step}-${ticket}.json`)
      return existsSync(file) ? readFileSync(file, 'utf8') : undefined
    },
    sessions,
    feedback: (step, ticket = '-') => {
      const file = control('feedback', `${step}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
    },
    started: (step, ticket) => sessions().filter((line) => line === session(step, ticket)).length,
    pids: (step, ticket = '-') => {
      const file = control('pids', `${step}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(Number) : []
    },
    prompt: (step, ticket = '-') => {
      const file = control('prompts', `${step}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8') : undefined
    },
    request: (step, ticket = '-') => {
      const file = control('requests', `${step}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8') : undefined
    },
    agents: (step, ticket = '-') => {
      const file = control('agents', `${step}-${ticket}.json`)
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
    },
    variables: (step, ticket = '-') => {
      const file = control('env', `${step}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
    },
  }
}
