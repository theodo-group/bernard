import { resolve } from 'node:path'
import { coreReviewers } from '@bernard/contracts/core/agents/review'
import { applyReview } from '@bernard/contracts/core/prompts/apply-review'
import { ciFix } from '@bernard/contracts/core/prompts/ci-fix'
import { codeReview } from '@bernard/contracts/core/prompts/code-review'
import { implement } from '@bernard/contracts/core/prompts/implement'
import { prepare } from '@bernard/contracts/core/prompts/prepare'
import { report } from '@bernard/contracts/core/prompts/report'
import { tickets } from '@bernard/contracts/core/prompts/tickets'
import { validate } from '@bernard/contracts/core/prompts/validate'
import { type CoreContext, coreSlots } from '@bernard/contracts/core/slots'
import type { Prompt } from '@bernard/contracts/prompt/prompt'
import { resolveSlots } from '@bernard/contracts/prompt/slots'
import { aRenderContext } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import { render } from '#render/render.ts'
import { emptyTree, loadTree, type SourceTree } from '#render/sources.ts'
import { createRenderer, type RenderContext } from '#render/templates.ts'

// TODO: delete with the Handlebars core templates: it only proves the TypeScript port says what the templates said.
const context: RenderContext = aRenderContext()
const core = loadTree(resolve(import.meta.dirname, '../../../core'), 'core')

const skills: Record<string, Prompt<CoreContext['slots']>> = {
  implement: implement(),
  validate: validate(),
  'code-review': codeReview(),
  'apply-review': applyReview(),
  prepare: prepare(),
  'ci-fix': ciFix(),
  report: report(),
  tickets: tickets(),
}

const normalised = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n+/g, '\n')
    .trim()

function slotValues(overlay: SourceTree): Record<string, unknown> {
  const { render: run } = createRenderer(new Map(), new Map())
  const values: Record<string, unknown> = {}
  for (const [name, file] of overlay.slots) {
    const keys = name.split('.')
    const last = keys.pop() ?? name
    let node = values
    for (const key of keys) {
      const child = node[key]
      const next: Record<string, unknown> = typeof child === 'object' && child !== null ? { ...child } : {}
      node[key] = next
      node = next
    }
    node[last] = run(file, context).trimEnd()
  }
  return values
}

const overlays: [string, SourceTree][] = [
  ['the core defaults', emptyTree()],
  [
    'the slots of fixtures/claude-code',
    loadTree(resolve(import.meta.dirname, '../../../fixtures/claude-code/.factory'), '.factory'),
  ],
]

describe.each(overlays)('the core delivery prompts, with %s', (_label, overlay) => {
  const out = render({ core, overlay, context, overrides: [] })
  const values = slotValues(overlay)
  const ctx: CoreContext = { ...context, slots: resolveSlots(coreSlots, { values, ctx: context }) }

  it.each(Object.entries(skills))('say what the %s template said', (name, prompt) => {
    const skill = out.skills.find((s) => s.name === name)
    let expected = skill?.body ?? ''
    if (name === 'prepare') {
      const template = skill?.files.find((f) => f.path === 'feature-section.template.md')?.content ?? ''
      expected = `${expected.replace('in the shape of `feature-section.template.md`, next to this file', 'in the shape of [the template](#the-template)')}\n## The template\n\n${template}`
    }
    if (name === 'code-review' && typeof values.checks === 'object') {
      expected = expected.replace(
        ctx.slots.checks.command,
        `${ctx.slots.checks.command} When it documents none, say so in the recap and go on.`,
      )
    }
    expect(normalised(prompt.text(ctx))).toBe(normalised(expected))
  })

  it.each(coreReviewers.map((agent) => [agent.name, agent] as const))('say what the %s agent said', (name, agent) => {
    const body = out.agents.find((a) => a.name === name)?.body ?? ''
    expect(normalised(agent.prompt.text(ctx))).toBe(normalised(body))
  })
})
