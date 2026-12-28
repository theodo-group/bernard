import { describe, expect, it } from 'vitest'
import { commandGuide, overview, unknownCommand } from './usage.ts'

describe('the page of an unknown command', () => {
  it.each([
    ['rnu', 'run'],
    ['stauts', 'status'],
    ['vint', 'init'],
  ])('suggests the closest command: %j is %j', (typed, expected) => {
    expect(unknownCommand(typed)).toContain(`Did you mean "${expected}"?`)
  })

  it('suggests the head of a group for a word within two edits of it', () => {
    expect(unknownCommand('optimize')).toContain('Did you mean "optimise"?')
  })

  it('suggests the first command in order when two are as close', () => {
    expect(unknownCommand('sin')).toContain('Did you mean "sync"?')
  })

  it('suggests nothing for a word that is the closest command itself', () => {
    expect(unknownCommand('coder up')).not.toContain('Did you mean')
  })

  it('prints the overview past two edits', () => {
    const page = unknownCommand('shove')
    expect(page).not.toContain('Did you mean')
    expect(page).toContain(overview())
  })
})

describe('the guides', () => {
  it("print each option with the command's own text", () => {
    expect(commandGuide('block')).toContain('The ticket the block goes to; without it, the feature.')
    expect(commandGuide('resume')).toContain('The ticket the event goes to; without it, the feature.')
    expect(commandGuide('run')).toContain("The project's pipeline to run the feature through")
    expect(commandGuide('run')).not.toContain('instead of each one')
  })

  it('say a generated pipeline names the feature left out <pipeline>-<YYYY-MM-DD>', () => {
    expect(commandGuide('run').replace(/\s+/g, ' ')).toContain('<pipeline>-<YYYY-MM-DD>')
  })

  it("print an option's value as its command names it", () => {
    expect(commandGuide('interventions export')).toContain('    --from <day>\n')
    expect(commandGuide('resume')).toContain('    --from <step>\n')
  })

  it('list only the options of their command', () => {
    expect(commandGuide('sync')).not.toContain('--forward')
  })

  it('print --version on the overview only', () => {
    expect(overview()).toContain('--version')
    expect(commandGuide('run')).not.toContain('--version')
  })
})
