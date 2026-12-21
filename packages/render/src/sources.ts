import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { RenderError } from './templates.ts'

export interface SourceFile {
  /** Path shown in error messages, e.g. `core/agents/review-tests.md`. */
  label: string
  content: string
}

export interface SkillSource {
  name: string
  entry: SourceFile
  /** Files of the skill folder, keyed by their path relative to it (always `/`-separated). */
  files: Map<string, SourceFile>
}

/** The content of `core/` or of a project's `.factory/` overlay. */
export interface SourceTree {
  skills: Map<string, SkillSource>
  agents: Map<string, SourceFile>
  fragments: Map<string, SourceFile>
  /** Only an overlay fills slots. */
  slots: Map<string, SourceFile>
}

export function emptyTree(): SourceTree {
  return { skills: new Map(), agents: new Map(), fragments: new Map(), slots: new Map() }
}

/** Reads a content tree. `label` prefixes paths in error messages (`core`, `.factory`). */
export function loadTree(root: string, label: string): SourceTree {
  const tree = emptyTree()

  for (const skill of findSkills({ dir: join(root, 'skills'), label: `${label}/skills` })) {
    const known = tree.skills.get(skill.name)
    if (known) {
      throw new RenderError(`skill "${skill.name}" is defined twice: ${folderOf(known)} and ${folderOf(skill)}`)
    }
    tree.skills.set(skill.name, skill)
  }

  for (const [map, folder] of [
    [tree.agents, 'agents'],
    [tree.fragments, 'fragments'],
    [tree.slots, 'slots'],
  ] as const) {
    for (const file of markdownFiles(join(root, folder))) {
      map.set(file.slice(0, -'.md'.length), {
        label: `${label}/${folder}/${file}`,
        content: readFileSync(join(root, folder, file), 'utf8'),
      })
    }
  }

  return tree
}

/** Fingerprint of a core item, recorded in the lock so a changed overridden item gets flagged. */
export function hashSkill(skill: SkillSource): string {
  const hash = createHash('sha256')
  for (const [rel, file] of [...skill.files].sort(([a], [b]) => a.localeCompare(b))) {
    hash.update(rel).update('\0').update(file.content).update('\0')
  }
  return hash.digest('hex')
}

export function hashFile(file: SourceFile): string {
  return createHash('sha256').update(file.content).digest('hex')
}

function folderOf(skill: SkillSource): string {
  return skill.entry.label.slice(0, -'/SKILL.md'.length)
}

function findSkills({ dir, label }: { dir: string; label: string }): SkillSource[] {
  return subdirs(dir).flatMap((name) => {
    const path = join(dir, name)
    const entries = readdirSync(path)
    const misnamed = entries.find((entry) => entry !== 'SKILL.md' && entry.toUpperCase() === 'SKILL.MD')
    if (misnamed) {
      throw new RenderError(`${label}/${name}/${misnamed}: a skill's entry file is named SKILL.md, exactly so`)
    }
    if (!entries.includes('SKILL.md')) {
      return findSkills({ dir: path, label: `${label}/${name}` })
    }
    const files = new Map<string, SourceFile>()
    for (const file of walk(path).filter((file) => basename(file) !== 'README.md')) {
      const rel = relative(path, file).split(sep).join('/')
      files.set(rel, { label: `${label}/${name}/${rel}`, content: readFileSync(file, 'utf8') })
    }
    const entry = files.get('SKILL.md')
    if (!entry) {
      throw new RenderError(`${label}/${name}: a skill folder needs a SKILL.md, named exactly so`)
    }
    return [{ name, entry, files }]
  })
}

function subdirs(dir: string): string[] {
  if (!existsSync(dir)) {
    return []
  }
  return readdirSync(dir)
    .filter((entry) => statSync(join(dir, entry)).isDirectory())
    .sort()
}

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return []
  }
  return readdirSync(dir)
    .filter((entry) => entry.endsWith('.md') && statSync(join(dir, entry)).isFile())
    .sort()
}

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const path = join(dir, entry)
      return statSync(path).isDirectory() ? walk(path) : [path]
    })
}
