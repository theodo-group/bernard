import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ConfigError } from '#cli/config.ts'
import { CORE_DIR } from '#cli/package.ts'

/** The reference template, shipped with the package, that fits the runner's contract (docs/overlay/coder.md). */
const REFERENCE_TEMPLATE = join(CORE_DIR, 'coder', 'template')

export interface TemplateFolder {
  dir: string
  version: string
}

export function templateFolder(
  { root, scratch }: { root: string; scratch: string },
  dockerfile: string | undefined,
): TemplateFolder {
  const files = {
    'main.tf': readFileSync(join(REFERENCE_TEMPLATE, 'main.tf'), 'utf8'),
    '.terraform.lock.hcl': readFileSync(join(REFERENCE_TEMPLATE, '.terraform.lock.hcl'), 'utf8'),
    'tools.Dockerfile': readFileSync(join(REFERENCE_TEMPLATE, 'tools.Dockerfile'), 'utf8'),
    Dockerfile: readFileSync(dockerfilePath(root, dockerfile), 'utf8'),
  }
  const dir = join(root, scratch, 'coder', 'template')
  mkdirSync(dir, { recursive: true })
  const hash = createHash('sha256')
  for (const [name, content] of Object.entries(files)) {
    hash.update(`${name}\0${content}\0`)
    const path = join(dir, name)
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) {
      writeFileSync(path, content)
    }
  }
  return { dir, version: hash.digest('hex').slice(0, 16) }
}

function dockerfilePath(root: string, dockerfile: string | undefined): string {
  if (dockerfile === undefined) {
    return join(REFERENCE_TEMPLATE, 'Dockerfile')
  }
  const path = resolve(root, dockerfile)
  if (!existsSync(path)) {
    throw new ConfigError(`the runner's dockerfile ${dockerfile} does not exist in ${root}`)
  }
  return path
}
