import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { addressComments } from '@bernard/contracts/core/prompts/address-comments'
import { appHygiene } from '@bernard/contracts/core/prompts/app-hygiene'
import { improveApp } from '@bernard/contracts/core/prompts/improve-app'
import { improveTests } from '@bernard/contracts/core/prompts/improve-tests'
import { maintenanceTickets } from '@bernard/contracts/core/prompts/maintenance-tickets'
import { optimise } from '@bernard/contracts/core/prompts/optimise'
import { testHygiene } from '@bernard/contracts/core/prompts/test-hygiene'
import { upgradeDependencies } from '@bernard/contracts/core/prompts/upgrade-dependencies'
import { type CoreContext, coreSlots } from '@bernard/contracts/core/slots'
import type { Prompt } from '@bernard/contracts/prompt/prompt'
import { resolveSlots } from '@bernard/contracts/prompt/slots'
import { aRenderContext } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import { render } from '#render/render.ts'
import { loadTree } from '#render/sources.ts'

const fixture = resolve(import.meta.dirname, '../../../fixtures/claude-code/.factory')
const base = aRenderContext()
const rendered = render({
  core: loadTree(resolve(import.meta.dirname, '../../../core'), 'core'),
  overlay: loadTree(fixture, '.factory'),
  context: base,
  overrides: [],
})
const slotText = (name: string): string => readFileSync(resolve(fixture, `slots/${name}.md`), 'utf8')
const ctx: CoreContext = {
  ...base,
  slots: resolveSlots(coreSlots, {
    values: { checks: { command: slotText('checks.command') }, review: { detectors: slotText('review.detectors') } },
    ctx: base,
  }),
}

const normalised = (text: string): string => text.replace(/\s+/g, ' ').trim()
const skillBody = (name: string): string => rendered.skills.find((skill) => skill.name === name)?.body ?? ''

const RULES_OF = {
  app: /in `files\.app`[\s\S]*?same thing\./,
  tests: /in `files\.tests`[\s\S]*?already checks\./,
}
const rulesOf = (kind: keyof typeof RULES_OF): string =>
  RULES_OF[kind].exec(skillBody('maintenance-tickets'))?.[0] ?? ''

const pointerTo = (kind: keyof typeof RULES_OF, skill: string): [RegExp, string] => [
  /The \*\*`[a-z-]+`\*\* rules, in the _What qualifies_ section of `[^`]+`, say what is worth a change\. The rest of that skill is for the `tickets` step: do none of it\./,
  `The **\`${skill}\`** rules say what is worth a change, and the \`tickets\` step checks your findings against them too: ${rulesOf(kind)}`,
]

const cases: { name: string; prompt: Prompt<CoreContext['slots']>; rewrites: [RegExp, string][] }[] = [
  { name: 'improve-app', prompt: improveApp(), rewrites: [] },
  { name: 'improve-tests', prompt: improveTests(), rewrites: [] },
  { name: 'upgrade-dependencies', prompt: upgradeDependencies(), rewrites: [] },
  { name: 'address-comments', prompt: addressComments(), rewrites: [] },
  { name: 'optimise', prompt: optimise(), rewrites: [] },
  {
    name: 'maintenance-tickets',
    prompt: maintenanceTickets(),
    rewrites: [
      [
        /The `app-hygiene` and `test-hygiene` steps read the rules of their kind here too\./,
        'The `app-hygiene` and `test-hygiene` steps look for findings by the rules of their kind.',
      ],
    ],
  },
  { name: 'app-hygiene', prompt: appHygiene(), rewrites: [pointerTo('app', 'app-hygiene')] },
  { name: 'test-hygiene', prompt: testHygiene(), rewrites: [pointerTo('tests', 'test-hygiene')] },
]

describe('a core maintenance prompt', () => {
  it.each(cases)('$name writes the text its Handlebars template renders', ({ name, prompt, rewrites }) => {
    const expected = rewrites.reduce((text, [from, to]) => text.replace(from, () => to), skillBody(name))
    expect(skillBody(name)).not.toBe('')
    expect(normalised(prompt.text(ctx))).toBe(normalised(expected))
  })
})
