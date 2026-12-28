import { optimise } from '@bernard/contracts/core/prompts/optimise'
import { prepare } from '@bernard/contracts/core/prompts/prepare'
import { coreSlots } from '@bernard/contracts/core/slots'
import { resolveSlots } from '@bernard/contracts/prompt/slots'
import { describe, expect, it } from 'vitest'

const context = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'Acme', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
}

const ctx = { ...context, slots: resolveSlots(coreSlots, { values: {}, ctx: context }) }

const RENDERED_SKILL = optimise().text(ctx)

describe('the optimise prompt', () => {
  it.each([
    [
      'ends unproven a cause a change after its lastAt may have removed, fixed only once the follow-up resolves it',
      /`git log --since <lastAt> -- \.factory\/`[\s\S]*may have removed is never changed again\.[\s\S]*Otherwise it ends `fixed` when the `followUps` show its key `resolved`, and `unproven` otherwise, both with `\{ commit, since \}`/,
    ],
    [
      'leaves out of the file a live cause whose key is followed pending, so its runsSince does not restart',
      /may have removed is never changed again\. When the digest's `followUps` show its key `pending`, the cause is already followed: leave it out of the file/,
    ],
    [
      'leaves a cause whose key is followed pending out of the causes of the file',
      /The causes of the file are the ones that touch the feature, bar a cause whose key is followed `pending`/,
    ],
    [
      'never ends a major cause none but past the cap or for an expired follow-up',
      /A major cause ends `changed`, `issue`, `fixed` or `unproven`, never `none`, bar two cases[\s\S]*a major cause past the third is recorded with the action `none` and `reason` `cap`[\s\S]*A followed key whose verdict is `expired` ends `none` with `reason` `expired`/,
    ],
    [
      'ends none a minor cause not acted on, with reason minor',
      /a minor cause not acted on ends `none` with `reason` `minor`/,
    ],
    [
      'records every followed key that is not pending in the optimise.json of every feature of the run',
      /Read `followUps` first\. Each followed `key` whose `verdict` is not `pending` is recorded in the `optimise\.json` of every feature of the run, whether a cause of the run touches it or not/,
    ],
    [
      'ends a resolved key fixed, leaves a pending one out of the file and ends an expired one none',
      /`resolved` ends `fixed`[\s\S]*`recurred` is acted on again[\s\S]*`pending` is left out of the file: recording it again would restart its `runsSince`, and it would never expire; `expired` ends `none` with `reason` `expired`/,
    ],
    [
      'gives fixed and unproven a commit and a since',
      /`fixed` has `commit`, `since` and `watch`; `unproven` has `commit`, `since`, `tradeoff`, `expectedGain` and `watch`/,
    ],
    [
      'reads the key of every cause, review causes included',
      /Every cause carries a `key`[\s\S]*`failure:<step>:<failureClass>`, `review:<step>:<reviewer>:<category>\[:<rule>\]`, `crash:<step>`, `exhausted:<step>` or `changes-requested:<step>`/,
    ],
    [
      "reads a review cause's shared count and its one finding sample",
      /each failed attempt is shared among the groups of its findings, so its `count` may be a fraction[\s\S]*A review cause's sample is one finding: `finding`, its index in the `findings` of that `handoff\.json`, its `excerpt` and its `fix`/,
    ],
    [
      'stamps every optimise.json of a run with the same analysedAt, by which the digest counts the runs',
      /with `analysedAt` an ISO 8601 date and time, the same in every file this run writes, since the digest counts the `optimise` runs by their distinct `analysedAt`/,
    ],
    ['gives every cause a rank', /the cause's `rank`, `major` or `minor`, which every cause carries/],
    [
      "reads a sample's record only when its excerpt leaves the root cause open",
      /read the file a sample's `record` names only when its excerpt leaves the root cause open/,
    ],
    [
      'ranks the live causes by cost',
      /Rank the live causes by cost: the lost attempts first \(`failure` and `review`\), then the crashes \(`crash`\), then the human rounds/,
    ],
    [
      'calls major the causes behind about 80% of the cost',
      /about 80% of the cost of all the live causes are the major ones/,
    ],
    ['makes the smallest change per major cause', /Act on each major cause[\s\S]*smallest change to `\.factory\/`/],
    [
      'makes at most 3 changes a run',
      /at most 3 changes to the overlay in a run[\s\S]*recorded with the action `none` and `reason` `cap`/,
    ],
    ['takes one minor cause only when no cause is major', /Act on one minor cause only when no cause is major/],
    [
      'touches nothing outside .factory/, its rendered folders and the feature folders, never the core prompts',
      /Touch nothing outside `\.factory\/`, the folders the factory renders from it and the feature folders: never the engine, its core prompts included/,
    ],
    [
      'changes a slot, the params or the source of a project prompt, never a core prompt',
      /a line of a slot, a prompt's params or a project prompt's source in `\.factory\/`[\s\S]*A core prompt is never edited[\s\S]*rebuilt in `\.factory\/pipelines\.ts` from the core's export, with a project prompt in the step/,
    ],
    [
      'reads the prompt, its params or the slot the step ran with',
      /then what the step ran with in `\.factory\/`: the prompt, its params or the slot, and the config/,
    ],
    ['drafts, never files, a cause only the engine fixes', /drafted, not filed[\s\S]*action `issue`/],
    [
      "searches the engine repository's open and closed issues before drafting one",
      /Search the issues of the engine's repository first[\s\S]*open and closed/,
    ],
    [
      'adds to the description of the open issue that covers the cause, never a comment',
      /An open issue that covers the cause gets an addition to its description, never a comment/,
    ],
    ['links the closed issue a new one extends', /A closed issue the cause extends gets a new issue that links it/],
    ['writes an addition as its issue number and text', /`\{ number, addition \}` for an addition/],
    ['writes optimise.json in each analysed feature', /optimise\.json` in each analysed feature/],
    [
      'states the cost of a cause in attempts, crashes or rounds, or in minutes or dollars for the usage lens',
      /`cost`[\s\S]*attempts, crashes or rounds lost[\s\S]*`cost` in minutes or dollars/,
    ],
    [
      'ranks the steps by totalMs, never by costUsd, with its own 80% cut',
      /rank the `steps` by `totalMs`, never by `costUsd`[\s\S]*about 80% of the total are the major ones/,
    ],
    [
      'names the levers: models in the config, a step model and a step effort in the pipelines',
      /The levers are `models`[\s\S]*in `\.factory\/factory\.config\.ts`[\s\S]*a step's `model` and a step's `effort` in `\.factory\/pipelines\.ts`/,
    ],
    [
      'gives a cheaper model or a lower effort to a slow step that passes first time',
      /passes first time[\s\S]*slow or costly gets a cheaper model or a lower effort/,
    ],
    [
      'gives a stronger model or effort to a step that keeps failing on a cheap one',
      /keeps failing on a cheap model or a low effort[\s\S]*gets a stronger one/,
    ],
    ['states the quality risk as the tradeoff', /quality risk of a cheaper model or a lower effort is the `tradeoff`/],
    [
      'shares the cap of 3 changes between both lenses',
      /at most 3 changes to the overlay in a run, both lenses together/,
    ],
    ['reads withoutUsage as a caveat', /Read `withoutUsage` as a caveat/],
    [
      'reads the machine usage of each step, one row per runner, platform and method, and the attempts without it',
      /`machines`, the machine usage of its attempts, one row per `runner`, `platform` and `method`[\s\S]*the `median` and `max` of their CPU time \(`cpuMs`\) and of their peak of memory \(`peakMemoryBytes`[\s\S]*`withoutMeasure`, the attempts of the row without each figure, and `withoutMachine`, the attempts whose record holds no machine usage/,
    ],
    [
      'never mixes the machine figures of two runners, platforms or methods',
      /compare figures only within one row, never across two runners, platforms or methods[\s\S]*never add two rows up/,
    ],
    [
      'reads the tiers and withoutModel of each step in the digest',
      /the `tiers` it ran on[\s\S]*`withoutModel`, the attempts whose record holds no model/,
    ],
    [
      'leaves the command steps out of the count of session attempts',
      /count the attempts of the steps that run a session, leaving out the command steps of `\.factory\/pipelines\.ts`, the ones with `command` or `script`/,
    ],
    [
      'skips the usage lens with one line when more than half of the attempts carry no model',
      /When more than half of those attempts carry no model \(`withoutModel`\), skip the usage lens: say so in one line of the handoff's `summary`, and record no usage cause, with no row per step/,
    ],
    [
      'names the tier as a lever and tiers as what a step runs on today',
      /a step's `model` being its tier\. A step's `tiers` is what it runs on today, empty when the step sets no tier/,
    ],
    ['tags each cause with its lens', /`lens` `failures`[\s\S]*`lens` `usage`/],
    [
      'writes the lens and the key in optimise.json',
      /optimise\.json` in each analysed feature: `\{ analysedAt, causes: \[\{ lens, key, id, summary, rank, action/,
    ],
    [
      'weighs each change by its trade-off, its expected gain and what to watch',
      /`tradeoff`[\s\S]*a slot many steps read costs in every one of their sessions[\s\S]*`expectedGain`[\s\S]*`watch`/,
    ],
  ])('%s', (_rule, pattern) => {
    expect(RENDERED_SKILL).toMatch(pattern)
  })

  it('does not forbid a cost in minutes or tokens', () => {
    expect(RENDERED_SKILL).not.toContain('a cost never names')
  })
})

describe('the commit of the analysis', () => {
  it('commits the optimise.json files of the run as one atomic commit', () => {
    expect(prepare({ optimise: true }).text(ctx)).toContain(
      'The `optimise.json` files of the run are one atomic commit: `chore(optimise): record the analysis of <count> features`.',
    )
  })

  it('leaves every word of the analysis out of the prompt of the other pipelines', () => {
    expect(prepare().text(ctx)).not.toMatch(/optimise|digest|Follow-up|Rank|🟥/i)
  })
})

describe('the description template of the optimise section', () => {
  const template = prepare({ optimise: true }).text(ctx)

  it('ranks the causes in a table of rank, cause, action and cost', () => {
    expect(template).toContain('| Rank | Cause | Action | Cost |')
    expect(template).not.toMatch(/\| Lens \|/)
  })

  it('draws the rank of a major cause as a red bar of 1 to 5 squares and a minor one as a yellow square', () => {
    expect(template).toContain('<🟥🟥🟥⬜⬜ for a major cause, 🟨 for a minor one>')
    expect(template).toMatch(
      /A major cause's bar holds 1 to 5 filled squares, its cost's share of the highest cost of its lens/,
    )
  })

  it('ranks the causes of the digest and of the usage lens, and leaves the appended followed keys out of the ranking table', () => {
    expect(template).toContain(
      "one row per entry of its handoff's `causes` that is a cause of the `digest` step's last handoff or a cause of the usage lens, keyed `usage:<step>`",
    )
    expect(template).toContain('leaving out the followed keys the handoff appends after them')
  })

  it('marks the 80% cut with a row after the last major cause', () => {
    expect(template).toContain('| — | cut at 80% | — | — |')
    expect(template).toContain('The row `| — | cut at 80% | — | — |` follows the last major cause.')
  })

  it('draws no Mermaid chart', () => {
    expect(template).not.toContain('```mermaid')
    expect(template).toContain('draw no Mermaid chart')
  })

  it('proposes each changed or issue cause with two findings cited by handoff path and index, a short diff, a trade-off and a watch', () => {
    expect(template).toContain('A proposal per cause that ends `changed` or `issue`')
    expect(template).toContain(
      '> <a finding, quoted> — `docs/features/<feature>/.pipeline/<ticket>/code-review-<n>/handoff.json`, `findings[<i>]`',
    )
    expect(template).toContain('> <a second finding, quoted> — `<its handoff.json path>`, `findings[<i>]`')
    expect(template).toContain('Quote up to two findings of its evidence (a review cause holds one, its sample)')
    expect(template).toContain('never by a link to the forge')
    expect(template).toContain('<the diff to .factory/, cut to about 15 lines>')
    expect(template).toContain('**Trade-off:** <one line>. **Watch:** <one line>.')
  })

  it("tables the digest's follow-ups by key and verdict", () => {
    expect(template).toContain('| Follow-up | Verdict | Since | Attempts | Occurrences |')
    expect(template).toContain('one row per entry of the `followUps` of the `digest` step')
  })

  it('gives each action its mark in the legend', () => {
    expect(template).toContain(
      '🔧 changed in the overlay · 📝 issue drafted, or an addition to the description of issue #<number> · ✅ fixed · ⏳ unproven · ⚪ no action',
    )
  })

  it('leaves out the minor rows first past what the forge keeps', () => {
    expect(template).toContain('When the description runs over what the forge keeps, leave out the minor rows first')
  })

  it('nests the diff of a proposal inside the template block without closing it', () => {
    expect(template).toMatch(/^````markdown\n[\s\S]*```diff\n[\s\S]*\n```\n[\s\S]*\n````\n/m)
  })
})
