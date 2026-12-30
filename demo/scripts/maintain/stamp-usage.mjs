// Stamps the result lines of the records under <project>/docs/features with the usage, model and effort a real run records
// (IDR optimise), so the demo's digest has a profile of the steps to read: `implement` is slow, on the deepest model and effort.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const sessions = {
  implement: {
    usage: {
      durationMs: 900_000,
      inputTokens: 420_000,
      outputTokens: 38_000,
      costUsd: 4.2,
      cpuMs: 240_000,
      peakMemoryBytes: 1_887_436_800,
      machine: { runner: 'coder', platform: 'linux', method: 'pss-smaps' },
    },
    model: 'claude-opus-5-5',
    effort: 'high',
  },
  validate: {
    usage: {
      durationMs: 150_000,
      inputTokens: 90_000,
      outputTokens: 6_000,
      costUsd: 0.6,
      cpuMs: 30_000,
      peakMemoryBytes: 629_145_600,
      machine: { runner: 'coder', platform: 'linux', method: 'pss-smaps' },
    },
    model: 'claude-sonnet-5-5',
    effort: 'medium',
  },
}

function* logs(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      yield* logs(path)
    } else if (name === 'log.jsonl') {
      yield path
    }
  }
}

const [project] = process.argv.slice(2)
let stamped = 0
for (const path of logs(join(project, 'docs', 'features'))) {
  const lines = readFileSync(path, 'utf8')
    .split('\n')
    .map((text) => {
      if (text === '') {
        return text
      }
      const line = JSON.parse(text)
      if (line.kind !== 'result' || sessions[line.step] === undefined) {
        return text
      }
      stamped += 1
      return JSON.stringify({ ...line, ...sessions[line.step] })
    })
  writeFileSync(path, lines.join('\n'))
}
console.log(`stamped ${stamped} result lines with usage, model and effort`)
