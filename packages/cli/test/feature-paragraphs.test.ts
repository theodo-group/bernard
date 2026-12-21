import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const readPrepareSkill = (harnessDir: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${harnessDir}/skills/prepare/SKILL.md`, import.meta.url)), 'utf8')

const PARAGRAPHS_BULLET =
  "  - The project's own paragraphs, at the end of `featureSection`, after every other paragraph of the template and before the drafted issues."

const kindSections = (skill: string) => {
  const ticketAt = skill.indexOf("- `kind: 'ticket'`")
  const featureAt = skill.indexOf("- `kind: 'feature'`")
  return { ticket: skill.slice(ticketAt, featureAt), feature: skill.slice(featureAt) }
}

describe('the feature.paragraphs slot of the prepare skill', () => {
  it("lists this repo's demos not run, read from the latest verify handoff of each ticket", () => {
    const { feature } = kindSections(readPrepareSkill('.claude'))

    expect(feature).toContain(
      `${PARAGRAPHS_BULLET} Add a **Demos not run:** paragraph when a demo of a ticket was not run`,
    )
    expect(feature).toContain(
      "Read each ticket's highest `verify-<n>` directory under `docs/features/<feature>/.pipeline/<ticket>/`, and in its `handoff.json` the entries of `results` whose `state` is `not-run`",
    )
    expect(feature).toContain('`git show origin/bernard/records:<path>`')
    expect(feature).toContain('Leave the paragraph out when no demo was left not run.')
  })

  it("adds the demo app's Migrations paragraph", () => {
    const { feature } = kindSections(readPrepareSkill('demo/app/.claude'))

    expect(feature).toContain(
      `${PARAGRAPHS_BULLET} Add a **Migrations** paragraph when the tickets add files to \`db/migrations/\`: \`**Migrations:**\``,
    )
    expect(feature).toContain('Leave the paragraph out when the feature adds no migration.')
  })

  it.each(['fixtures/claude-code/.claude', 'fixtures/pi/.pi', 'fixtures/copilot/.github'])(
    'adds no paragraph for a project that does not fill the slot, right after the featureCloses bullet in %s',
    (harnessDir) => {
      const lines = readPrepareSkill(harnessDir).trimEnd().split('\n')

      expect(lines.slice(-2)).toEqual([
        "  - `featureCloses`: the one line that closes the feature's issue when the pull request merges. The feature has no issue the forge closes: leave it out.",
        `${PARAGRAPHS_BULLET} Add no paragraph.`,
      ])
    },
  )

  it.each(['.claude', 'demo/app/.claude', 'fixtures/claude-code/.claude'])(
    "leaves the description of a ticket's own pull request without the paragraphs in %s",
    (harnessDir) => {
      const { ticket } = kindSections(readPrepareSkill(harnessDir))

      expect(ticket).toContain('`body`: the template, filled.')
      expect(ticket).not.toContain("The project's own paragraphs")
    },
  )
})
