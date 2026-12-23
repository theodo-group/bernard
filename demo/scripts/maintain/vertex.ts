import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadConfig } from '../../../packages/cli/src/config.ts'
import { claudeCodeCredentials } from '../../../packages/cli/src/credentials/credentials.ts'
import { scratchProject } from '../../../packages/cli/test/helpers/projects/scratch-project.ts'
import { claudeCodeDriver } from '../../../packages/harness-claude-code/src/driver.ts'
import { claudeCodeModels } from '../../../packages/harness-claude-code/src/models.ts'

// A fake `claude`: a probe logs its model and the credentials it sees, and answers `answers/<model>` when it exists.
// Any other call, such as `claude setup-token`, is logged too.
const FAKE_CLAUDE = `#!/bin/sh
if [ "$1" != -p ]; then echo "claude $*" >> "$FAKE_DIR/calls"; exit 1; fi
echo "$4 token=\${CLAUDE_CODE_OAUTH_TOKEN:-} key=\${ANTHROPIC_API_KEY:-} project=\${ANTHROPIC_VERTEX_PROJECT_ID:-}" >> "$FAKE_DIR/probes"
if [ -e "$FAKE_DIR/answers/$4" ]; then cat "$FAKE_DIR/answers/$4"; fi
`

const project = scratchProject({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  models: { claudeCode: { fast: 'claude-haiku-4-5', balanced: 'claude-sonnet-5-5', deep: 'claude-opus-5-5' } },
}
`,
})
const fake = join(project.root, 'fake')
const config = await loadConfig(join(project.cwd, '.factory'))
const models = claudeCodeModels(config)

const VERTEX = {
  CLAUDE_CODE_USE_VERTEX: '1',
  ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
  CLOUD_ML_REGION: 'global',
  VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
  GOOGLE_APPLICATION_CREDENTIALS: join(project.root, 'vertex-key.json'),
}

function reset(): void {
  rmSync(fake, { recursive: true, force: true })
  mkdirSync(join(fake, 'bin'), { recursive: true })
  writeFileSync(join(fake, 'bin', 'claude'), FAKE_CLAUDE)
  chmodSync(join(fake, 'bin', 'claude'), 0o755)
}

function answer(model: string, { status, message }: { status: number; message: string }): void {
  mkdirSync(join(fake, 'answers'), { recursive: true })
  writeFileSync(
    join(fake, 'answers', model),
    JSON.stringify({ type: 'result', is_error: true, api_error_status: status, result: message }),
  )
}

const lines = (file: string) =>
  existsSync(join(fake, file)) ? readFileSync(join(fake, file), 'utf8').trim().split('\n').toSorted() : []

function claim(holds: boolean, what: string): void {
  if (!holds) {
    throw new Error(`false: ${what}`)
  }
  console.log(`✓ ${what}`)
}

async function credentials(variables: Record<string, string>) {
  const said: string[] = []
  const prompted: string[] = []
  const setup = {
    env: {
      PATH: `${join(fake, 'bin')}:${resolve(process.execPath, '..')}:/usr/local/bin:/usr/bin:/bin`,
      HOME: project.root,
      FAKE_DIR: fake,
      ...variables,
    },
    say: (line: string) => {
      said.push(line)
      console.log(`  say: ${line}`)
    },
    prompt: async (question: string) => {
      prompted.push(question)
      return ''
    },
    checked: false,
    models,
  }
  try {
    return { said, prompted, credential: await claudeCodeCredentials(setup), error: undefined }
  } catch (error) {
    console.log(`  refused: ${error instanceof Error ? error.message : String(error)}`)
    return { said, prompted, credential: undefined, error: error instanceof Error ? error.message : String(error) }
  }
}

try {
  console.log('==> (a) Vertex set, with an OAuth token, a saved token and an API key too')
  reset()
  const savedToken = join(project.root, '.config', 'bernard', 'claude-oauth-token')
  mkdirSync(join(project.root, '.config', 'bernard'), { recursive: true })
  writeFileSync(savedToken, 'sk-ant-saved\n', { mode: 0o644 })
  chmodSync(savedToken, 0o644)
  const a = await credentials({ ...VERTEX, CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-token', ANTHROPIC_API_KEY: 'sk-ant-key' })
  claim(
    a.said.includes(
      `Claude Code sessions use Google Vertex AI, project acme-ai; CLAUDE_CODE_OAUTH_TOKEN is set too and not used; the token saved in ${savedToken} is set too and not used; ANTHROPIC_API_KEY is set too and not used`,
    ),
    'it says the sessions use Vertex and the project, and that the token, the saved token and the API key are not used',
  )
  claim(
    JSON.stringify(lines('probes')) ===
      JSON.stringify([
        'claude-haiku-4-5 token= key= project=acme-ai',
        'claude-opus-5-5 token= key= project=acme-ai',
        'claude-sonnet-5-5 token= key= project=acme-ai',
      ]),
    "it tries each tier's model on Vertex, with neither token nor key",
  )
  const exported = claudeCodeDriver({ env: a.credential ?? {}, models, handoffs: config.handoffs }).environment()
  console.log(`  the sessions' exports: ${JSON.stringify(exported)}`)
  claim(
    JSON.stringify(exported) ===
      JSON.stringify({
        CLAUDE_CODE_USE_VERTEX: '1',
        ANTHROPIC_VERTEX_PROJECT_ID: 'acme-ai',
        CLOUD_ML_REGION: 'global',
        GOOGLE_APPLICATION_CREDENTIALS: VERTEX.GOOGLE_APPLICATION_CREDENTIALS,
        VERTEX_REGION_CLAUDE_HAIKU_4_5: 'us-east5',
        CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
      }),
    "the sessions' exports hold the Vertex variables and no token",
  )
  rmSync(savedToken)

  console.log('==> (b) Vertex set, with no project')
  reset()
  const { ANTHROPIC_VERTEX_PROJECT_ID: _, ...noProject } = VERTEX
  const b = await credentials(noProject)
  claim(
    b.error === 'CLAUDE_CODE_USE_VERTEX=1 needs ANTHROPIC_VERTEX_PROJECT_ID',
    'the run is refused, naming ANTHROPIC_VERTEX_PROJECT_ID',
  )

  console.log('==> (c) Vertex answers 404 for the deep model, at a terminal')
  reset()
  answer('claude-opus-5-5', { status: 404, message: 'Publisher model claude-opus-5-5 not found in region global' })
  const c = await credentials(VERTEX)
  claim(
    c.error === 'Vertex refuses claude-opus-5-5 (404: Publisher model claude-opus-5-5 not found in region global)',
    'the run is refused, naming the model and the answer',
  )
  claim(
    c.prompted.length === 0 && lines('calls').length === 0,
    'nothing is asked at the terminal, and `claude setup-token` is never started',
  )

  console.log('==> (d) Vertex answers 429 for the fast model')
  reset()
  answer('claude-haiku-4-5', { status: 429, message: 'Quota exceeded for claude-haiku-4-5' })
  const d = await credentials(VERTEX)
  claim(
    d.said.includes('warning: Vertex answers 429 for claude-haiku-4-5: Quota exceeded for claude-haiku-4-5'),
    'it warns of the 429',
  )
  claim(d.credential?.vertexProject === 'acme-ai', 'and the run goes on with the Vertex credential')
} finally {
  project.remove()
}
