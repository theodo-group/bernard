import {
  type AgentFrontmatter,
  AgentFrontmatterSchema,
  type SkillFrontmatter,
  SkillFrontmatterSchema,
} from '@bernard/contracts/frontmatter'
import type { OverridableKind } from '@bernard/contracts/override'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { hashFile, hashSkill, type SkillSource, type SourceFile, type SourceTree } from './sources.ts'
import { createRenderer, declaredSlots, type RenderContext, RenderError } from './templates.ts'

export interface Override {
  kind: OverridableKind
  name: string
}

export interface RenderInput {
  core: SourceTree
  overlay: SourceTree
  context: RenderContext
  overrides: readonly Override[]
}

export interface RenderedFile {
  /** Relative to the skill folder, `/`-separated. */
  path: string
  content: string
}

export interface RenderedSkill {
  name: string
  frontmatter: SkillFrontmatter
  body: string
  /** Supporting files, `SKILL.md` excluded. */
  files: RenderedFile[]
}

export interface RenderedAgent {
  name: string
  frontmatter: AgentFrontmatter
  body: string
}

export interface RenderOutput {
  skills: RenderedSkill[]
  agents: RenderedAgent[]
  /** Fingerprint of each overridden core item, so a later core change gets flagged. */
  overrides: { kind: OverridableKind; name: string; coreHash: string }[]
}

/** Assembles core and overlay, fills slots and fragments, and validates the result. */
export function render({ core, overlay, context, overrides }: RenderInput): RenderOutput {
  const skills = merge('skill', { core: core.skills, overlay: overlay.skills, overrides })
  const agents = merge('agent', { core: core.agents, overlay: overlay.agents, overrides })
  const fragments = merge('fragment', { core: core.fragments, overlay: overlay.fragments, overrides })

  const templates = [
    ...[...skills.values()].flatMap((skill) => [...skill.files.values()].filter((f) => f.label.endsWith('.md'))),
    ...agents.values(),
    ...fragments.values(),
  ]
  const declared = new Set(templates.flatMap(declaredSlots))
  for (const [name, slot] of overlay.slots) {
    if (!declared.has(name)) {
      const known = [...declared].sort().join(', ') || 'none'
      throw new RenderError(`${slot.label}: no template declares slot "${name}" (declared: ${known})`)
    }
  }

  const { render: run } = createRenderer(fragments, overlay.slots)

  return {
    skills: [...skills.values()].map((skill) => renderSkill(skill, (file) => run(file, context))),
    agents: [...agents].map(([name, file]) => {
      const { frontmatter, body } = splitFrontmatter(file, { text: run(file, context), schema: AgentFrontmatterSchema })
      if (frontmatter.name !== name) {
        throw new RenderError(`${file.label}: name "${frontmatter.name}" must match the file name`)
      }
      return { name, frontmatter, body }
    }),
    overrides: overrides.map(({ kind, name }) => ({ kind, name, coreHash: coreHash(core, { kind, name }) })),
  }
}

function renderSkill(skill: SkillSource, run: (file: SourceFile) => string): RenderedSkill {
  const { entry } = skill
  const { frontmatter, body } = splitFrontmatter(entry, { text: run(entry), schema: SkillFrontmatterSchema })
  if (frontmatter.name !== skill.name) {
    throw new RenderError(`${entry.label}: name "${frontmatter.name}" must match the folder name`)
  }
  const files = [...skill.files]
    .filter(([path]) => path !== 'SKILL.md')
    .map(([path, file]) => ({ path, content: path.endsWith('.md') ? run(file) : file.content }))
  return { name: skill.name, frontmatter, body, files }
}

function merge<T>(
  kind: OverridableKind,
  { core, overlay, overrides }: { core: Map<string, T>; overlay: Map<string, T>; overrides: readonly Override[] },
): Map<string, T> {
  const declared = new Set(overrides.filter((o) => o.kind === kind).map((o) => o.name))
  for (const name of declared) {
    if (!core.has(name)) {
      throw new RenderError(`override of ${kind} "${name}": the core has no such ${kind}`)
    }
    if (!overlay.has(name)) {
      throw new RenderError(`override of ${kind} "${name}": .factory/ does not provide it`)
    }
  }
  for (const name of overlay.keys()) {
    if (core.has(name) && !declared.has(name)) {
      throw new RenderError(
        `.factory/ replaces the core ${kind} "${name}" without declaring it: add { kind: '${kind}', name: '${name}', reason } to overrides`,
      )
    }
  }
  return new Map([...core, ...overlay])
}

function splitFrontmatter<S extends z.ZodType>(
  file: SourceFile,
  { text, schema }: { text: string; schema: S },
): { frontmatter: z.output<S>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!match) {
    throw new RenderError(`${file.label}: missing --- frontmatter ---`)
  }
  const parsed = schema.safeParse(parseYaml(match[1] ?? ''))
  if (!parsed.success) {
    throw new RenderError(`${file.label}: invalid frontmatter\n${z.prettifyError(parsed.error)}`)
  }
  return { frontmatter: parsed.data, body: text.slice(match[0].length).replace(/^\n+/, '') }
}

function coreHash(core: SourceTree, { kind, name }: { kind: OverridableKind; name: string }): string {
  const missing = new RenderError(`override of ${kind} "${name}": the core has no such ${kind}`)
  if (kind === 'skill') {
    const skill = core.skills.get(name)
    if (!skill) {
      throw missing
    }
    return hashSkill(skill)
  }
  const file = (kind === 'agent' ? core.agents : core.fragments).get(name)
  if (!file) {
    throw missing
  }
  return hashFile(file)
}
