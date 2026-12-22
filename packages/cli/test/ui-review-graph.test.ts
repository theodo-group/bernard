import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { answerSchema } from '@bernard/contracts/answer'
import { resolvePipeline } from '@bernard/contracts/config'
import { HandoffName } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline'
import { graphsOfRequest } from '@bernard/orchestrator/request-graphs'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadTeamConfig } from '#cli/config.ts'
import { pipelinePage } from '#cli/pipeline.ts'

type Config = Awaited<ReturnType<typeof loadTeamConfig>>

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const SAMPLE_SHOTS = fileURLToPath(new URL('../../viewer/screenshots/sample-shots.json', import.meta.url))

const IMPLEMENT = HandoffName.parse('implement')
const UI_REVIEW = HandoffName.parse('ui-review')
const APPLY_REVIEW = HandoffName.parse('apply-review')

const passed = { result: 'passed', openQuestions: [] }
const checks = { command: 'pnpm test', green: true }

const implementAnswer = (shots: unknown) => ({
  outcome: passed,
  handoff: { criteria: [], findingsFrom: null, verdicts: [], checks, shots },
})

const uiFinding = {
  shot: 'handoff',
  severity: 'major',
  criterion: 'A state is never told by a color alone',
  summary: 'The failed step is only red.',
  evidence: 'tmp/ui-review/handoff.png: the step badge has no icon.',
}

const applyReviewAnswer = (handoff: Record<string, unknown>) => ({
  outcome: passed,
  handoff: {
    findingsFrom: 'docs/features/x/.pipeline/01/code-review-1',
    verdicts: [],
    checks,
    uiFindingsFrom: null,
    uiVerdicts: [],
    ...handoff,
  },
})

describe("this repo's viewer graph", () => {
  let config: Config
  let feature: Pipeline

  beforeAll(async () => {
    config = await loadTeamConfig(fileURLToPath(new URL('../../../.factory', import.meta.url)))
    const resolved = resolvePipeline(config, 'feature')
    if ('error' in resolved) {
      throw new Error(resolved.error)
    }
    feature = resolved.pipeline
  })

  it('offers the tickets step the viewer graph for a change to what the viewer shows', () => {
    const viewer = graphsOfRequest(feature).find(({ name }) => name === 'viewer')

    expect(viewer?.description).toContain('A change to what the viewer shows')
    expect(viewer?.ending).toBe('merge')
  })

  it('runs the code-review and ui-review lanes in parallel, then the screenshots step', () => {
    expect(feature.delivery.graphs?.viewer?.steps.review).toMatchObject({
      parallel: ['code-review', 'ui-review'],
      onPass: 'screenshots',
    })
    expect(feature.delivery.graphs?.viewer?.steps.screenshots).toMatchObject({
      script: 'screenshots',
      onPass: 'merge',
    })
  })

  it('sends a failed code-review or ui-review lane back to apply-review, and blocks once the review step has spent its failures', () => {
    expect(feature.delivery.graphs?.viewer?.steps.review).toMatchObject({
      onFail: 'apply-review',
      onExhausted: 'BLOCK',
    })
  })

  it('draws code-review and ui-review as lanes of one review state, followed by screenshots', async () => {
    const { page } = await pipelinePage({ cwd: ROOT, pipeline: 'feature' })

    expect(page).toContain(
      '| `review`, runs `code-review`, `ui-review` at once | 2 failures | `screenshots` | `apply-review` | `BLOCK` |',
    )
    expect(page).toContain(
      '| `screenshots`, runs a command | 2 failures | `merge--prepare` | `screenshots` | `BLOCK` |',
    )
    expect(page).toContain('state "code-review" as ticket_viewer_review_code_review_code_review')
    expect(page).toContain('state "ui-review" as ticket_viewer_review_ui_review_ui_review')
    expect(page).toContain('ticket_viewer_review --> ticket_viewer_screenshots : passed')
    expect(page).toContain('ticket_viewer_review --> ticket_viewer_apply_review : failed')
  })

  it('keeps the review lanes from writing in the same folder', () => {
    expect(feature.scopes['code-review']?.write).toEqual(['tmp/factory/**', 'packages/docs/.vitepress/.temp/**'])
    expect(feature.scopes['ui-review']?.write).toEqual(['tmp/ui-review/**'])
  })

  it("accepts the sample shot of the viewer's screenshots in the implement handoff", () => {
    const sample = JSON.parse(readFileSync(SAMPLE_SHOTS, 'utf8'))

    expect(answerSchema(IMPLEMENT, config.handoffs).safeParse(implementAnswer(sample)).success).toBe(true)
  })

  it('accepts an implement handoff with no shot, for a ticket that changed no page', () => {
    expect(answerSchema(IMPLEMENT, config.handoffs).safeParse(implementAnswer([])).success).toBe(true)
  })

  it.each([
    {
      refused: 'an action with an empty role',
      shot: { name: 'home', route: '/', ready: ['x'], before: [{ click: { role: '', name: 'Handoff' } }] },
      at: [0, 'before', 0],
    },
    {
      refused: 'an action with a role that is not an ARIA role',
      shot: { name: 'home', route: '/', ready: ['x'], before: [{ click: { role: 'Tab', name: 'Handoff' } }] },
      at: [0, 'before', 0],
    },
    { refused: 'a name outside [a-z0-9-]+', shot: { name: 'Handoff', route: '/', ready: ['x'] }, at: [0, 'name'] },
    { refused: 'a route not from /', shot: { name: 'home', route: 'project', ready: ['x'] }, at: [0, 'route'] },
    { refused: 'no ready text', shot: { name: 'home', route: '/', ready: [] }, at: [0, 'ready'] },
    {
      refused: 'an unknown action',
      shot: { name: 'home', route: '/', ready: ['x'], before: [{ hover: { role: 'tab', name: 'Handoff' } }] },
      at: [0, 'before', 0],
    },
  ])('refuses a shot with $refused in the implement handoff', ({ shot, at }) => {
    const parsed = answerSchema(IMPLEMENT, config.handoffs).safeParse(implementAnswer([shot]))

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'shots', ...at])
  })

  it('refuses two shots with the same name in the implement handoff', () => {
    const shot = { name: 'run', route: '/', ready: ['x'] }

    const parsed = answerSchema(IMPLEMENT, config.handoffs).safeParse(implementAnswer([shot, shot]))

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'shots', 1, 'name'])
  })

  it('accepts an apply-review handoff that hands off new shots for the UI review', () => {
    const answer = applyReviewAnswer({ shots: [{ name: 'home', route: '/', ready: ['Runs'] }] })

    expect(answerSchema(APPLY_REVIEW, config.handoffs).safeParse(answer).success).toBe(true)
  })

  it('refuses a shot with an unknown role in the apply-review handoff', () => {
    const answer = applyReviewAnswer({
      shots: [{ name: 'home', route: '/', ready: ['x'], before: [{ waitFor: { role: 'Tab', name: 'Handoff' } }] }],
    })

    const parsed = answerSchema(APPLY_REVIEW, config.handoffs).safeParse(answer)

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'shots', 0, 'before', 0])
  })

  it('accepts a ui-review handoff with its shots, screenshots and findings', () => {
    const answer = {
      outcome: { result: 'failed', failureClass: 'ui-findings', error: 'one major finding', openQuestions: [] },
      handoff: { shots: ['handoff'], screenshots: ['tmp/ui-review/handoff.png'], findings: [uiFinding] },
    }

    expect(answerSchema(UI_REVIEW, config.handoffs).safeParse(answer).success).toBe(true)
  })

  it('refuses a ui-review finding of an unknown severity', () => {
    const answer = {
      outcome: passed,
      handoff: { shots: [], screenshots: [], findings: [{ ...uiFinding, severity: 'critical' }] },
    }

    const parsed = answerSchema(UI_REVIEW, config.handoffs).safeParse(answer)

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'findings', 0, 'severity'])
  })

  it('accepts an apply-review handoff that answers the findings of the UI review', () => {
    const answer = applyReviewAnswer({
      uiFindingsFrom: 'docs/features/x/.pipeline/01/ui-review-1',
      uiVerdicts: [
        { finding: 0, verdict: 'fixed' },
        { finding: 1, verdict: 'contested', proof: 'packages/viewer/README.md § Bernard' },
      ],
    })

    expect(answerSchema(APPLY_REVIEW, config.handoffs).safeParse(answer).success).toBe(true)
  })

  it('accepts an apply-review handoff with no UI review to answer, as in the ticket graph', () => {
    expect(answerSchema(APPLY_REVIEW, config.handoffs).safeParse(applyReviewAnswer({})).success).toBe(true)
  })

  it('refuses a contested answer to a UI finding with no proof', () => {
    const answer = applyReviewAnswer({
      uiFindingsFrom: 'docs/features/x/.pipeline/01/ui-review-1',
      uiVerdicts: [{ finding: 0, verdict: 'contested' }],
    })

    const parsed = answerSchema(APPLY_REVIEW, config.handoffs).safeParse(answer)

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(['handoff', 'uiVerdicts', 0, 'proof'])
  })
})

describe("this repo's rendered skills for the viewer graph", () => {
  const rendered = (skill: string) => readFileSync(`${ROOT}.claude/skills/${skill}/SKILL.md`, 'utf8')

  it("judges the shots against the three rules of the viewer's README", () => {
    const skill = rendered('ui-review')

    expect(skill).toContain('**A state is never told by a color alone**')
    expect(skill).toContain('**Only `transform` and `opacity` animate**')
    expect(skill).toContain('**`prefers-reduced-motion` is honored**')
  })

  it('reads the shots of the latest apply-review handoff before those of implement', () => {
    expect(rendered('ui-review')).toContain('the `shots` of the latest `apply-review` handoff that carries any')
  })

  it('makes a changed page with no shot a finding', () => {
    expect(rendered('ui-review')).toContain(
      "A changed page with no shot is a finding, its `shot` being the page's route.",
    )
  })

  it('makes a state the fixture lacks a finding that adds it to the fixture', () => {
    expect(rendered('ui-review')).toContain(
      'it is a finding asking the ticket to add that state to `fixtures/viewer-run/`',
    )
  })

  it("shows the screenshots of assets/<feature> in the feature's pull request description", () => {
    expect(rendered('prepare')).toContain(
      "  - The feature's screenshots, in `featureSection`, after every other paragraph of the template and before the drafted issues. Run `git fetch origin assets/<feature>`: when the branch does not exist, add no paragraph.",
    )
    expect(rendered('prepare')).toContain(
      '`![<shot>](https://github.com/theodo-group/bernard/blob/assets/<feature>/<ticket>/<shot>.png?raw=true)`',
    )
  })
})
