import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { onTestFinished } from 'vitest'

export function aRenderContext() {
  return {
    project: { name: 'Acme', language: 'French' },
    paths: { features: 'docs/features', scratch: 'tmp/factory' },
    harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  }
}

export function aFolder(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'factory-render-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}
