import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// A fake `claude`: each session logs its skill and ticket, and answers from the files of FAKE_DIR. A session whose
// `hang/<skill>-<ticket>` file exists starts, then waits until `release` removes it, as a long session. A session
// answers `blocked` while its `blocked/<skill>` file exists, and copies `writes/<skill>/` then `writes/<skill>-<ticket>/`
// into its working copy first, then removes the paths `removes/<skill>` lists, and commits when its `commits/<skill>` file
// exists. A session whose request carries a reviewer's feedback appends it to `feedback/<skill>-<ticket>`.
// A session whose `silent/<skill>-<ticket>` file exists takes it, then writes nothing and never ends. Each session
// writes its process id to `pids/<skill>-<ticket>`. A session answers the handoff `handoffs/<skill>.json` when it exists,
// and copies the `handoff.json` of its request's `ticketsHandoffDir` to `read/<skill>-<ticket>.json`.
const script = (dir: string) => `#!/bin/sh
FAKE_DIR='${dir}'
case "$2" in /*) ;; *) exit 0 ;; esac
skill="\${2#/}"
ticket=$(printf '%s' "$*" | grep -o '"ticket": "[^"]*"' | head -1 | cut -d'"' -f4)
echo "$skill \${ticket:--}" >> "$FAKE_DIR/sessions"
mkdir -p "$FAKE_DIR/pids" && echo $$ >> "$FAKE_DIR/pids/$skill-\${ticket:--}"
tickets_dir=$(printf '%s' "$*" | grep -o '"ticketsHandoffDir": "[^"]*"' | head -1 | cut -d'"' -f4)
if [ -n "$tickets_dir" ]; then mkdir -p "$FAKE_DIR/read" && cp "$tickets_dir/handoff.json" "$FAKE_DIR/read/$skill-$ticket.json"; fi
if [ -d "$FAKE_DIR/writes/$skill" ]; then cp -R "$FAKE_DIR/writes/$skill/." .; fi
if [ -d "$FAKE_DIR/writes/$skill-\${ticket:--}" ]; then cp -R "$FAKE_DIR/writes/$skill-\${ticket:--}/." .; fi
if [ -e "$FAKE_DIR/removes/$skill" ]; then while read -r path; do rm -f "$path"; done < "$FAKE_DIR/removes/$skill"; fi
feedback=$(printf '%s' "$*" | grep -o '"feedback": "[^"]*"' | head -1 | cut -d'"' -f4)
if [ -n "$feedback" ]; then mkdir -p "$FAKE_DIR/feedback" && echo "$feedback" >> "$FAKE_DIR/feedback/$skill-\${ticket:--}"; fi
if [ -e "$FAKE_DIR/commits/$skill" ]; then git add -A && git commit -q -m "chore: $skill \${ticket:-feature}"; fi
idle() { sleep 300 & child=$!; trap 'kill $child 2>/dev/null; exit 143' TERM; wait $child; exit 0; }
trap 'exit 143' TERM
while [ -e "$FAKE_DIR/hang/$skill-\${ticket:--}" ]; do sleep 0.2; done
if [ -e "$FAKE_DIR/silent/$skill-\${ticket:--}" ]; then rm "$FAKE_DIR/silent/$skill-\${ticket:--}"; idle; fi
outcome='{"result":"passed","openQuestions":[]}'
if [ "$skill" = tickets ] || [ "$skill" = maintenance-tickets ]; then
  outcome='{"result":"passed","openQuestions":[],"tickets":'"$(cat "$FAKE_DIR/tickets.json")"'}'
fi
if [ -e "$FAKE_DIR/blocked/$skill" ]; then
  outcome='{"result":"blocked","error":"stuck","openQuestions":[]}'
fi
handoff='{"summary":"done"}'
if printf '%s' "$*" | grep -q '"step": "[^"]*describe"'; then
  handoff='{"summary":"done","description":{"kind":"feature","featureTitle":"feat: it","featureSection":"It."}}'
  if [ -n "$ticket" ]; then handoff='{"summary":"done","description":{"kind":"ticket","title":"feat: it","body":"It."}}'; fi
fi
if [ -e "$FAKE_DIR/handoffs/$skill.json" ]; then handoff=$(cat "$FAKE_DIR/handoffs/$skill.json"); fi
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
  hang: (skill: string, ticket?: string) => void
  silence: (skill: string, ticket?: string) => void
  release: (skill: string, ticket?: string) => void
  block: (skill: string) => void
  unblock: (skill: string) => void
  write: (skill: string, file: { path: string; content: string; ticket?: string }) => void
  remove: (skill: string, path: string) => void
  commit: (skill: string) => void
  handOff: (skill: string, handoff: Record<string, unknown>) => void
  ticketsHandoffRead: (skill: string, ticket: string) => string | undefined
  sessions: () => string[]
  feedback: (skill: string, ticket?: string) => string[]
  started: (skill: string, ticket?: string) => number
  pids: (skill: string, ticket?: string) => number[]
}

export function fakeClaude(dir: string): FakeClaude {
  const bin = join(dir, 'bin')
  const control = (...path: string[]) => join(dir, ...path)
  const touch = (path: string) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '')
  }
  const session = (skill: string, ticket = '-') => `${skill} ${ticket}`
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
    hang: (skill, ticket = '-') => touch(control('hang', `${skill}-${ticket}`)),
    silence: (skill, ticket = '-') => touch(control('silent', `${skill}-${ticket}`)),
    release: (skill, ticket = '-') => rmSync(control('hang', `${skill}-${ticket}`)),
    block: (skill) => touch(control('blocked', skill)),
    unblock: (skill) => rmSync(control('blocked', skill)),
    write: (skill, { path, content, ticket }) => {
      const target = control('writes', ticket === undefined ? skill : `${skill}-${ticket}`, path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
    },
    remove: (skill, path) => {
      rmSync(control('writes', skill, path), { force: true })
      mkdirSync(control('removes'), { recursive: true })
      appendFileSync(control('removes', skill), `${path}\n`)
    },
    commit: (skill) => touch(control('commits', skill)),
    handOff: (skill, handoff) => {
      mkdirSync(control('handoffs'), { recursive: true })
      writeFileSync(control('handoffs', `${skill}.json`), JSON.stringify(handoff))
    },
    ticketsHandoffRead: (skill, ticket) => {
      const file = control('read', `${skill}-${ticket}.json`)
      return existsSync(file) ? readFileSync(file, 'utf8') : undefined
    },
    sessions,
    feedback: (skill, ticket = '-') => {
      const file = control('feedback', `${skill}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
    },
    started: (skill, ticket) => sessions().filter((line) => line === session(skill, ticket)).length,
    pids: (skill, ticket = '-') => {
      const file = control('pids', `${skill}-${ticket}`)
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(Number) : []
    },
  }
}
